
const configStatus = {
  APPWRITE_ENDPOINT: Boolean(endpoint),
  APPWRITE_PROJECT_ID: Boolean(projectId),
  MOXIE_SERVER_API_KEY: Boolean(apiKey),
  MOXIE_APP_URL: Boolean(appUrl),
  SMTP_USER: Boolean(process.env.SMTP_USER?.trim()),
  SMTP_PASSWORD: Boolean(process.env.SMTP_PASSWORD?.trim()),
};

const missing = Object.entries(configStatus)
  .filter(([, configured]) => !configured)
  .map(([name]) => name);

const invalid = [];

if (endpoint) {
  try {
    const parsedEndpoint = new URL(endpoint);

    if (parsedEndpoint.protocol !== 'https:') {
      invalid.push({
        variable: 'APPWRITE_ENDPOINT',
        problem: 'Must use HTTPS.'
      });
    }
  } catch {
    invalid.push({
      variable: 'APPWRITE_ENDPOINT',
      problem: 'Must be a valid URL.'
    });
  }
}

if (appUrl) {
  try {
    const parsedAppUrl = new URL(appUrl);

    if (
      parsedAppUrl.protocol !== 'https:' &&
      parsedAppUrl.hostname !== 'localhost'
    ) {
      invalid.push({
        variable: 'MOXIE_APP_URL',
        problem: 'Must use HTTPS.'
      });
    }
  } catch {
    invalid.push({
      variable: 'MOXIE_APP_URL',
      problem: 'Must be a valid URL.'
    });
  }
}

const smtpPort = Number(process.env.SMTP_PORT || 465);

if (
  !Number.isInteger(smtpPort) ||
  ![465, 587].includes(smtpPort)
) {
  invalid.push({
    variable: 'SMTP_PORT',
    problem: 'Must be either 465 or 587.'
  });
}

if (missing.length > 0 || invalid.length > 0) {
  console.error('Moxie volunteer import configuration check failed:', {
    missing,
    invalid,
    configured: configStatus
  });

  const details = [
    ...missing.map(name => `${name} is missing.`),
    ...invalid.map(item => `${item.variable}: ${item.problem}`)
  ];

  return sendJson(res, 503, {
    error: 'Moxie email invitations cannot be sent because server configuration is incomplete.',
    details,
    missing,
    invalid,
    configured: configStatus
  });
}

console.info('Moxie volunteer import configuration check passed.');
