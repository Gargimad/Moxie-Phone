# Moxie Mobile PWA — setup guide

This is a **separate web/PWA client** for the existing Moxie PyQt6 project. It reuses the visual identity (original Moxie logos, hero image, Federo and Luxurious Roman fonts, and the light/dark palette) and targets the existing Appwrite database `moxie`.

It is a responsive web app that can be installed from a supported mobile browser. It is not an Android APK or an iOS App Store binary.

## What is included in this starter

- Appwrite email/password sign-in and sign-out.
- Volunteer and organization account creation through an Appwrite Function.
- Lookup of migrated Moxie user records by email, preserving existing numeric `userID` values.
- Organization CSV/XLSX volunteer imports with emailed one-time account activation codes.
- Volunteer profile read/update, opportunity browsing, signup rows, bookmarks, notifications, announcements, and organization membership display.
- TF-IDF opportunity recommendations personalized from profile skills/interests and recent opportunity activity.
- A separate organization workspace with organization metrics, event publishing, and permission-scoped volunteer matching.
- Community Help with curated guides and authenticated-member questions and replies.
- Responsive navigation based on the existing PyQt6 volunteer and organization navigation groups.
- PWA manifest, service worker, install prompt, and basic static-asset caching.
- Notification list reads the existing `notifications` table and refreshes while the app is open. The service worker can display a standards-based push payload, but **phone lock-screen push is not fully configured by this ZIP alone**; it requires a trusted push sender/subscription setup. See Notifications below.

Some desktop-only workflows are intentionally not represented as finished: QR check-in, exports, Google Calendar synchronization, desktop OTP/MFA, and every one of the original 77 database methods. The PWA has placeholders where those workflows need careful porting.

## 1. Configure the Appwrite web platform

In the Appwrite Console, open your Moxie project:

1. Add a **Web platform** for `localhost` for local development.
2. Add another Web platform for the exact production hostname where you deploy the PWA.
3. Keep your database ID as `moxie` and use the existing table IDs from the desktop migration.
4. Confirm the existing `users`, `volunteer_profiles`, `organizations`, `opportunities`, `event_signups`, `notifications`, `bookmarks`, `org_members`, and `announcements` columns match the desktop schema.

Opportunity browsing supports category, date, attendance type, and city/state/location filters. To enable the optional distance filter, add numeric `latitude` and `longitude` attributes to the `opportunities` table and populate both coordinates for listings. Users must grant browser location permission, and the site must be served from HTTPS or localhost.

Calendar event titles and entries in **My Events** open an opportunity details page. It displays the full description and any available event metadata. To show organizer links and contact details, add and populate optional string attributes on `opportunities`, such as `registration_url`, `event_url`, `contact_email`, `address`, `start_time`, and `end_time`. A directions link is generated from the saved location for in-person opportunities.

The browser app uses the Appwrite **client SDK**. Never put an Appwrite server API key in `.env`, React code, or a deployed PWA.

## 2. Configure environment variables

Copy `.env.example` to `.env` in this folder and fill in:

```env
VITE_APPWRITE_ENDPOINT=https://nyc.cloud.appwrite.io/v1
VITE_APPWRITE_PROJECT_ID=YOUR_PROJECT_ID
VITE_APPWRITE_DATABASE_ID=moxie
VITE_APPWRITE_BOOTSTRAP_FUNCTION_ID=YOUR_FUNCTION_ID
```

The endpoint and project ID are public project configuration, not secrets. Do not add `APPWRITE_API_KEY` or `MOXIE_SERVER_API_KEY` to this file.

### Chat with Moxie (Groq)

Chat uses the Vercel serverless endpoint at `api/moxie-chat.js`. Deploy the app to Vercel for this endpoint to be available; a static-only deployment does not provide the server-side API route. In the Vercel project settings, add:

- `GROQ_API_KEY`: a Groq API key, marked secret. This must only exist in the server environment and must never use a `VITE_` prefix.
- `APPWRITE_ENDPOINT` and `APPWRITE_PROJECT_ID`: server-side values used to verify the signed-in user's Appwrite JWT. If these are not set, the endpoint can use the corresponding `VITE_APPWRITE_ENDPOINT` and `VITE_APPWRITE_PROJECT_ID` values.
- `MOXIE_SERVER_API_KEY`: a server-only Appwrite API key used by authenticated role-checked APIs. Give it only read access to `users`, `organizations`, `org_members`, `volunteer_profiles`, and `opportunities`, plus read/write access to `announcements` and `event_signups`, and read/create access to `notifications`.
- The function uses Groq's `openai/gpt-oss-20b` production model. If Groq returns a model-not-found response, confirm the model is available to your Groq account and that Vercel deployed the latest function.

The chat sends the current conversation to Groq to generate replies. It is not persisted in Moxie. The endpoint requires an authenticated Appwrite user, limits message sizes and request frequency, and does not return the Groq API key to the browser. For local testing with the Vercel function, use the Vercel CLI (`vercel dev`) and set the variables in your local Vercel environment; do not commit local secret files.

## 3. Deploy the included bootstrap-user Appwrite Function

The old Moxie tables use integer `userID` values as foreign keys. Appwrite Auth has its own string user ID. The included function creates the corresponding Moxie `users` row and role profile after Appwrite Auth creates a new account.

Create an Appwrite Function with:

- Runtime: Node.js 20 (or a compatible supported Node runtime)
- Entrypoint: `src/main.js`
- Install command: `npm install`
- Use the included `package.json` and `package-lock.json`; the function uses `node-appwrite` 33.0.0 for the `TablesDB` API.
- Execute access: authenticated users (Users) so a signed-in user can invoke it
- Environment variable `MOXIE_DATABASE_ID=moxie`
- Secret environment variable `MOXIE_SERVER_API_KEY` with a server API key that has only the required TablesDB row read/write permissions for the `users`, `volunteer_profiles`, and `organizations` tables

For deployments that already expose `APPWRITE_API_KEY`, the function also accepts that variable as a fallback. Prefer `MOXIE_SERVER_API_KEY` and a narrowly scoped key.

Upload the contents of `functions/bootstrap-user/` as the function source and deploy it. Copy its Function ID into `VITE_APPWRITE_BOOTSTRAP_FUNCTION_ID`.

The function verifies that the authenticated caller ID matches the Auth ID in the request. It creates a Moxie numeric userID on the server and creates a role profile row. It stores the marker `APPWRITE_AUTH_MANAGED` in the legacy `password` column because the old schema may require that field; **this is not the user's password and must never be used for authentication**. Appwrite Auth is the sole password authority for new PWA accounts.

The numeric allocator uses random IDs plus a collision check because the existing schema does not have a sequence/counter table. If you later add a dedicated sequence mechanism, replace this allocator with that stronger approach before high-volume use.

## 4. Set table and row permissions deliberately

This is essential. A table permission that grants all authenticated users read/write access can expose private volunteer profile information. Do not simply grant broad access to every table.

Recommended direction:

- Public opportunity discovery: grant only the read access needed for public opportunity rows.
- `users`: each user should only read their own row; server function creates rows.
- `volunteer_profiles`: owner-only read/update; organization access should be mediated by trusted workflows or narrowly scoped row permissions.
- `notifications`: only the matching user should read/update their own notifications.
- `bookmarks`, `event_signups`: only the matching user should access their own rows; organization-specific views need explicit permissions.
- `organizations` and `announcements`: grant public read only if those records are intended to be public; restrict writes to organization owners/admin workflows.

Organization announcements are published through the authenticated Vercel endpoint at `api/announcements.js`, which verifies the caller's Moxie organization role and linked organization profile before writing. Do not grant client-side create access to the `announcements` table. Enable row security and give the server key read access to `users` and `organizations`, plus read/write access to `announcements`. Announcement rows are readable by authenticated users; only their author receives update/delete permission. The table must include `announcementID` (integer), `orgID` (integer), `title` (string, at least 120 characters), `body` (string, at least 2,000 characters), and `created_at` (date/time or string).

Publishing an announcement also creates a private notification for each member in `org_members` for that organization. The server key therefore needs read access to `org_members` and `users`, and create access to `notifications`. The notifications table must support `notificationID` (integer), `userID` (integer), `message` (string), `type` (string), and `created_at` (date/time or string); `read_at` and `related_opportunity_id` should be optional, since announcements are not tied to an opportunity. Each notification is given read/update/delete permissions for its recipient's Appwrite account, resolved from the recipient's `users` row owner permission. The publish response reports when member notifications could not be delivered.

Organizations have a separate workspace: Dashboard, Events, Volunteers, Announcements, FAQ, Chat with Moxie, Community Help, and Organization Profile. The `organizations` table must include numeric `orgID` and `userID` attributes; index `orgID` so the bootstrap Function can allocate a unique ID when repairing a missing organization profile. Organization profiles use the existing `org_name`, `description`, `accepting_volunteers`, and `remote_friendly` attributes; ensure the organization has update permission for its own row. If an existing organization account has no profile row, saving its profile asks the bootstrap Appwrite Function to repair/create the row; that function must be deployed and executable by authenticated users. The Events page publishes opportunities through `api/opportunities.js`; the endpoint validates the Appwrite JWT and Moxie organization role, then writes the opportunity with authenticated-user read permission and author-only update/delete permissions. The `opportunities` table must support `opportunityID`, `orgID`, `title`, `description`, `category`, `city`, `state`, `event_date`, `is_remote`, and `created_at`. `event_date` is omitted when no date is provided and otherwise receives a `YYYY-MM-DD` value, so use a compatible string attribute. New records use the organization's numeric `orgID`.

The `/api/opportunities`, `/api/announcements`, `/api/organization-volunteers`, `/api/event-signups`, and `/api/organization-signups` endpoints require a Vercel deployment or `vercel dev` for local testing; plain `vite` does not serve serverless APIs. Configure server-side `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, and `MOXIE_SERVER_API_KEY`. The key needs read access to `users`, `organizations`, `org_members`, `volunteer_profiles`, and `opportunities`, plus read/write access to `announcements` and `event_signups`, and read/create access to `notifications`. Add exact-match indexes to `users.email`, `users.userID`, `organizations.userID`, `org_members.orgID`, `volunteer_profiles.userID`, `opportunities.opportunityID`, and `opportunities.orgID`; add indexes on `event_signups.opportunityID` and `notifications.userID`, and the unique composite signup index described below. Missing indexes can make Appwrite return HTTP 400 during lookups.

### Organization volunteer imports and account activation

The organization **Volunteers** page accepts `.csv` and `.xlsx` rosters with an `Email` column and either a `Name` column or `First Name` plus `Last Name`. It previews valid rows, reports malformed/duplicate rows, and sends up to 250 invitations per upload (5 MB maximum). Each invite links to the Moxie activation screen and contains a 12-character, one-time code that expires after seven days. The volunteer verifies the emailed code, chooses a password, and is signed in after their Moxie volunteer profile is ready. Activation also adds them to the inviting organization's `org_members` roster. Imports use the existing Moxie volunteer row/profile when the email already exists, preserving its numeric `userID`.

The import/activation APIs require a Vercel deployment or `vercel dev`; plain Vite does not run them. Configure these **server-only** Vercel environment variables:

- `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, and `MOXIE_DATABASE_ID` (usually `moxie`).
- `MOXIE_SERVER_API_KEY` with read access to `organizations`, read/update access to `users`, read/create access to `org_members`, and read/create/update access to `volunteer_activation_codes`.
- `RESEND_API_KEY` and `MOXIE_INVITE_FROM`. Verify the sender address/domain with Resend before sending invitations.
- `MOXIE_APP_URL`, the public HTTPS origin of the deployed Moxie app (for example `https://moxie.example`). Local development may use `http://localhost`.

Reuse the existing volunteer activation table if you have one; do not create a duplicate. Its Appwrite **table ID** must be `volunteer_activation_codes` (the display name can differ), and row security must be enabled with no client-facing permissions. Keep existing attributes such as `userID` and `attempts`; the roster flow does not use them. The roster flow writes `email` (email/string), `name` (string, 150), `orgID` (integer), `org_name` (string, 150), `code_hash` (string, 64), and `expires_at` (date/time or string containing an ISO 8601 timestamp). It updates `used_at` (date/time) when an invitation is redeemed. Add the missing `name` and `org_name` attributes, and an exact-match index on `code_hash`. Your existing `code_hash` varchar size of 500 and `expires_at` varchar size of 50 can store the values the flow writes; reducing the hash size to 64 and using a date/time column for expiry are optional schema cleanups, not blockers. The server stores only a SHA-256 hash of each code; the raw code is emailed and is never returned to the organization or written to the database. The server key must also be allowed to create `org_members` rows. Index `org_members.userID` and create a unique composite index on `org_members.userID` plus `orgID` to prevent duplicate memberships during simultaneous activations. Do not put the Resend key or Appwrite server key in `.env`, frontend code, or a `VITE_` variable.

The bootstrap Function grants an existing migrated user's `users` row read access and their volunteer profile read/update access when they first activate. It preserves any row permissions already configured. Confirm that the Function API key can update row permissions on `users` and `volunteer_profiles`. After successful activation, the server also marks the Moxie user row's `email_verified` attribute as `1`. Treat roster emails as personal data and import them only with the organization's authority to contact those volunteers.

The Volunteers page uses `/api/organization-volunteers` to show the names of people who joined the signed-in organization. The endpoint verifies the organization's role, restricts profile lookups to that organization's `org_members` rows, and returns names only. Keep the server API key off the client and do not grant organizations broad client-side read access to volunteer profiles.

Volunteer signups use `/api/event-signups`, which verifies the Appwrite JWT and Moxie volunteer role, checks that the opportunity exists, rejects duplicate user/opportunity registrations, and limits a group signup to 1–50 attendees. Add `group_size` (integer), `group_name` (string, maximum 100 characters), and `group_notes` (string, maximum 500 characters) to `event_signups`. Add an indexed composite unique index on `userID` and `opportunityID` to enforce one signup per account and opportunity, including concurrent requests. Signup rows are readable and editable only by the registering account; group notes should contain logistics only, not sensitive personal information.

Organization signup summaries are loaded through `/api/organization-signups`. The endpoint verifies the signed-in organization, resolves its `orgID`, and returns only signup counts, group names/notes, signup dates, and statuses for that organization's opportunities; it does not return volunteer user IDs or profile details. The server API key must be able to read `opportunities` and `event_signups`. Organization dashboard and Events totals use the reported group size, while individual group details appear under their event.

Volunteer match cards only use profiles the organization can already read under Appwrite permissions. If volunteer profiles are not readable, the match section reports that access is unavailable and does not expose profiles. To enable discovery, configure row-level read access only for volunteer profiles intended to be discoverable; do not make all volunteer profiles public. Matching compares visible volunteer skills, bio, interests, and career cluster against the organization's description and published opportunities. Contact details are not shown in match cards.

The volunteer Organizations page loads up to 300 readable rows from `organizations` as a public directory. Appwrite row reads can expose every attribute on a row, not just the fields shown in the UI. Do not grant public read to organization rows that contain private data; use rows containing only public information or a separate public directory table.

The directory's Join action creates an `org_members` row with numeric `memberID`, `userID`, and `orgID` attributes and the string `member_role` set to `member`. Allow authenticated volunteers to create rows in `org_members`; created rows receive read/update/delete permissions for that volunteer. Joining is immediate and does not require approval.

### Community Help tables

The Community Help page needs two additional tables in the `moxie` database. Create these in Appwrite before enabling questions and replies:

- `community_questions`: required attributes `title` (string, 120 characters), `body` (string, 2,000 characters), `userID` (integer), and `role` (string, 20 characters).
- `community_answers`: required attributes `questionID` (string, 36 characters; stores the question row ID), `body` (string, 1,500 characters), `userID` (integer), and `role` (string, 20 characters).

Enable row security on both tables. Allow authenticated users (`Users`) to create rows, but do not grant broad table-level read, update, or delete access. Each row is created with read permission for authenticated users and update/delete permissions for its author. Appwrite's `$createdAt` system attribute is used for display and does not need to be added manually.

Community posts are visible to all authenticated members. The page warns users not to share sensitive information, but a reporting and moderator workflow is not included yet. Keep the feature limited to a trusted user group until community moderation is in place.

### Recommendations

The Volunteer Match / Recommendations page ranks upcoming opportunities with in-browser TF-IDF text similarity using profile fields such as `skills`, `bio`, and optional interest/career-cluster fields, compared with opportunity titles, descriptions, categories, and locations. Existing bookmarks and signups are used as stronger interest signals than detail views. New detail views are kept in browser local storage, scoped to the signed-in Moxie `userID`; the list is capped at 200 events and recommendations ignore activity older than 90 days. This activity is not sent to an AI service or synchronized between devices. Users can clear locally stored view history from the recommendations page; existing bookmarks and signups remain in the Moxie account.

The included function gives the new user's own profile row owner read/update permissions and the user's row owner read permission. Existing migrated rows may need row permissions added before the PWA can see them. Table/row permissions must be checked in Appwrite Console before real users test the PWA.

## 5. Install and run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`). The localhost Web platform must exist in Appwrite.

Build for deployment:

```bash
npm run build
npm run preview
```

Deploy the generated `dist/` folder to an HTTPS static host. The manifest and service worker require HTTPS in production (localhost is allowed for development).

Run the automated checks with `npm test` and `npm run build`.

## 6. Authentication notes

- Existing migrated users can sign in after they create an Appwrite Auth account using the same email address, because the PWA maps the authenticated email to the existing Moxie `users.email` row. Their original numeric `userID` is retained.
- Existing SQLite passwords are not migrated into Appwrite Auth. Users must set a new Appwrite password through the chosen account onboarding process.
- New registrations create the Appwrite Auth account first, then invoke the bootstrap Function to create the numeric Moxie row and role profile.
- Sign-in uses the role stored on the Moxie account; users only choose a role when registering. The eight-character password minimum applies to new registrations, not sign-in.
- If an existing session cannot load its Moxie user/profile data, the sign-in screen now shows the Appwrite error instead of silently appearing to reject the credentials.
- If login says Appwrite denied read access to the `users` table, Auth accepted the credentials but the client cannot read the Moxie user row. In Appwrite Console, check table read permissions, row security, and a read permission for the signed-in user on that user's own row. Apply equivalent owner permissions to the user's volunteer or organization profile row; do not make private tables public.
- If registration reports an Appwrite bootstrap HTTP error with no response body, use the execution ID shown in the error to open **Appwrite Console → Functions → your bootstrap function → Executions** and inspect that execution's status, Errors, and Logs. An empty body means the function did not return its normal JSON result; check for a failed deployment/runtime or timeout. The Auth account remains created, so after correcting the function, retry Sign Up with the same email and password.
- If a failed registration left an Appwrite session active, retrying Sign Up with the same email now re-authenticates that account instead of attempting to create a second active session. Sign In also replaces an existing session using the credentials entered.
- The current PWA login does not implement the desktop app's email OTP/MFA modal. Configure Appwrite Auth MFA/email verification and add the corresponding UI before production if those are required policies.

## 7. Notifications: in-app vs phone push

The Notifications screen reads rows from Moxie's existing `notifications` table and periodically refreshes while the app is open. The service worker contains a `push` event handler, but this ZIP does not yet subscribe devices to a push provider or provide a sender. To receive lock-screen notifications while the PWA is closed, configure a web-push provider/subscription workflow (or Appwrite Messaging push where supported by the chosen deployment) and a trusted server-side sender. Do not put provider secrets in the PWA.

## 8. Important testing before inviting users

1. Test with a dedicated Appwrite test account, not a real volunteer's account.
2. Confirm that a volunteer can only see their own profile and notifications.
3. Confirm that an organization cannot read unrelated volunteers' private profile fields.
4. Confirm signup/bookmark uniqueness constraints and error handling.
5. Confirm `users.email` is indexed/unique and the custom `userID` field is populated on all migrated records.
6. Confirm existing rows have suitable permissions; schema and indexes alone do not grant access.
7. Test desktop and PWA against the same Appwrite data only after permissions and the function are configured.

This project is a functional PWA foundation, not a claim that every desktop workflow has already been ported. The original PyQt6 project and SQLite database are not modified by this separate folder.
