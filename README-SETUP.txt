MOXIE GMAIL SMTP VOLUNTEER INVITATION UPDATE

Replacement files are arranged in their original project paths.
Copy these files over the matching files in your Moxie-Phone project.

New dependency:
  npm install nodemailer

This command also updates package-lock.json. The package.json in this bundle
already declares nodemailer; package-lock.json is not included because the
package registry was unreachable while preparing this bundle.

Vercel Environment Variables (server-side only):
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=465
  SMTP_USER=your-gmail-address
  SMTP_PASSWORD=your-Google-App-Password
  SMTP_FROM_NAME=Moxie
  MOXIE_ACTIVATION_CODE_EXPIRY_HOURS=24

Keep the existing server-side Appwrite variables:
  APPWRITE_ENDPOINT
  APPWRITE_PROJECT_ID
  MOXIE_DATABASE_ID (if you already use it; otherwise default is moxie)
  MOXIE_SERVER_API_KEY
  MOXIE_APP_URL=https://moxie-phone.vercel.app

Do not prefix SMTP variables with VITE_. Do not put the Google App Password
in frontend code, GitHub, or chat. Use a Google App Password, not your normal
Gmail password.

After replacing files:
  1. Run: npm install nodemailer
  2. Run: npm test
  3. Run: npm run build
  4. Add/update the Vercel environment variables above and redeploy.

This changes invitation codes from 12-character hexadecimal to 8-digit
numeric codes. Previously issued 12-character codes will no longer work;
re-import those volunteers to issue new codes.

Gmail SMTP is appropriate for a small pilot, but Gmail sending limits and
Vercel function execution limits still apply. Do not assume a single import
of 250 volunteers will complete reliably; test with a small roster first.
