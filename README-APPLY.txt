# MoxiePhone authentication fix

This is a **two-file overlay patch** for the `Gargimad/Moxie-Phone` repository.
It is not a complete copy of the repository.

## Apply
1. Extract this ZIP.
2. Copy the two folders/files into the root of your existing Moxie-Phone checkout, allowing overwrite:
   - `src/lib/auth.ts`
   - `functions/bootstrap-user/src/main.js`
3. Commit/push the changes and let Vercel rebuild the frontend.
4. Redeploy the Appwrite Function using the contents of `functions/bootstrap-user/` as its source.
5. Keep the function's `MOXIE_SERVER_API_KEY` and `MOXIE_DATABASE_ID=moxie` environment variables configured. Do not put the server key in the Vite `.env`.

## What this changes
- A registration retry can reuse an Appwrite Auth account created by a previous failed bootstrap, instead of failing immediately because the email already exists.
- The frontend surfaces the function's actual response message and HTTP status.
- The function is idempotent for the common partial-write case: if the `users` row exists but the role profile row is missing, it creates the missing profile.
- Existing user role mismatches are reported instead of silently accepted.

## Important
This patch does not change Appwrite Console permissions, API-key scopes, table schemas/indexes, or Vercel environment variables. The function API key needs read/write access to the `users`, `volunteer_profiles`, and `organizations` tables. The function's Execute access must allow authenticated Users.

The patch was prepared from the repository files inspected during this conversation. Run `npm run build` in the project before deployment.
