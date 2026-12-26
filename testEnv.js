const configStatus = {
  APPWRITE_ENDPOINT: Boolean(endpoint),
  APPWRITE_PROJECT_ID: Boolean(projectId),
  MOXIE_SERVER_API_KEY: Boolean(apiKey),
  MOXIE_APP_URL: Boolean(appUrl),
  SMTP_USER: Boolean(process.env.SMTP_USER),
  SMTP_PASSWORD: Boolean(process.env.SMTP_PASSWORD),
};

const missing = Object.entries(configStatus)
  .filter(([, configured]) => !configured)
  .map(([name]) => name);

if (missing.length > 0) {
  console.error('Moxie volunteer import missing configuration:', missing);

  return sendJson(res, 503, {
    error: 'Missing server configuration.',
    missing
  });
}