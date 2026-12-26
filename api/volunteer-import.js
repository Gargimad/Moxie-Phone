
import { equalQuery, resolveOrganizationProfile } from '../server/moxie-organization.js';
import { sendMoxieEmail } from '../server/email.js';
import {
  createActivationRow,
  hashActivationCode,
  newActivationCode,
  readActivationRows,
  updateActivationRow,
  validEmail
} from '../server/volunteer-activation.js';

const ACTIVATION_TABLE = 'volunteer_activation_codes';
const MAX_VOLUNTEERS = 250;
const ROW_CONCURRENCY = 20;
const EMAIL_CONCURRENCY = 2;
const DEFAULT_EXPIRY_HOURS = 24;

function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function parseBody(body) {
  if (typeof body !== 'string') return body || {};

  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function expiryHours() {
  const configured = Number(
    process.env.MOXIE_ACTIVATION_CODE_EXPIRY_HOURS ||
    DEFAULT_EXPIRY_HOURS
  );

  return Number.isFinite(configured) && configured >= 1 && configured <= 168
    ? configured
    : DEFAULT_EXPIRY_HOURS;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function inviteEmail({ name, organizationName, code, activationUrl, hours }) {
  const safeName = escapeHtml(name);
  const safeOrganization = escapeHtml(organizationName);
  const safeCode = escapeHtml(code);
  const safeUrl = escapeHtml(activationUrl);

  return {
    subject: 'Activate your Moxie volunteer account',

    text:
      `Hi ${name},\n\n` +
      `${organizationName} invited you to join Moxie as a volunteer.\n\n` +
      `Open ${activationUrl}, enter your email address and this 8-digit activation code: ${code}\n\n` +
      `This code expires ${hours} hour${hours === 1 ? '' : 's'} after this invitation was sent. ` +
      `If it expires, contact your organization for a new invitation.\n\n` +
      `If you weren't expecting this invitation, you can ignore this email.`,

    html:
      `<p>Hi ${safeName},</p>` +
      `<p><strong>${safeOrganization}</strong> invited you to join Moxie as a volunteer.</p>` +
      `<p><a href="${safeUrl}">Open Moxie to activate your account</a>, ` +
      `then enter your email address and this 8-digit activation code:</p>` +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:5px">${safeCode}</p>` +
      `<p>This code expires ${hours} hour${hours === 1 ? '' : 's'} after this invitation was sent. ` +
      `If it expires, contact your organization for a new invitation.</p>` +
      `<p>If you weren't expecting this invitation, you can ignore this email.</p>`
  };
}

async function createInviteRecord({
  endpoint,
  databaseId,
  headers,
  organization,
  volunteer,
  appUrl,
  hours
}) {
  const { email, name, row, index } = volunteer;

  const code = newActivationCode();

  const expiresAt = new Date(
    Date.now() + hours * 60 * 60 * 1000
  ).toISOString();

  const activationRow = await createActivationRow(
    endpoint,
    databaseId,
    ACTIVATION_TABLE,
    headers,
    {
      email,
      name,
      orgID: organization.orgID,
      org_name: String(
        organization.org_name || 'A Moxie organization'
      ).slice(0, 150),
      code_hash: hashActivationCode(email, code),
      expires_at: expiresAt
    }
  );

  return {
    row,
    index,
    email,
    activationRow,
    message: {
      ...inviteEmail({
        name,
        organizationName:
          organization.org_name || 'A Moxie organization',
        code,
        activationUrl: `${appUrl}/?activate=1`,
        hours
      }),
      to: email
    }
  };
}

async function runWithConcurrency(items, concurrency, operation) {
  const results = new Array(items.length);
  let cursor = 0;

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await operation(items[index], index);
      }
    }
  );

  await Promise.all(workers);
  return results;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');

    return sendJson(res, 405, {
      error: 'Use POST to import volunteer invitations.'
    });
  }

  // --------------------------------------------------
  // SERVER CONFIGURATION
  // --------------------------------------------------

  const endpoint = (
    process.env.APPWRITE_ENDPOINT ||
    process.env.VITE_APPWRITE_ENDPOINT ||
    ''
  ).replace(/\/$/, '');

  const projectId =
    process.env.APPWRITE_PROJECT_ID ||
    process.env.VITE_APPWRITE_PROJECT_ID;

  const databaseId =
    process.env.MOXIE_DATABASE_ID ||
    process.env.VITE_APPWRITE_DATABASE_ID ||
    'moxie';

  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  const appUrl = process.env.MOXIE_APP_URL;

  const configStatus = {
    APPWRITE_ENDPOINT: Boolean(endpoint),
    APPWRITE_PROJECT_ID: Boolean(projectId),
    MOXIE_SERVER_API_KEY: Boolean(apiKey),
    MOXIE_APP_URL: Boolean(appUrl),
    SMTP_USER: Boolean(process.env.SMTP_USER),
    SMTP_PASSWORD: Boolean(process.env.SMTP_PASSWORD)
  };

  const missing = Object.entries(configStatus)
    .filter(([, configured]) => !configured)
    .map(([name]) => name);

  if (missing.length > 0) {
    console.error(
      'Moxie volunteer import missing configuration:',
      missing
    );

    return sendJson(res, 503, {
      error: 'Missing server configuration.',
      missing
    });
  }

  // --------------------------------------------------
  // VALIDATE APPLICATION URL
  // --------------------------------------------------

  let parsedAppUrl;

  try {
    parsedAppUrl = new URL(appUrl);
  } catch {
    return sendJson(res, 503, {
      error: 'MOXIE_APP_URL must be a valid HTTPS URL.'
    });
  }

  if (
    parsedAppUrl.protocol !== 'https:' &&
    parsedAppUrl.hostname !== 'localhost'
  ) {
    return sendJson(res, 503, {
      error: 'MOXIE_APP_URL must use HTTPS.'
    });
  }

  // --------------------------------------------------
  // VERIFY AUTHENTICATED APPWRITE USER
  // --------------------------------------------------

  const jwt = (
    req.headers.authorization || ''
  ).replace(/^Bearer\s+/i, '').trim();

  if (!jwt) {
    return sendJson(res, 401, {
      error: 'Sign in as an organization to import volunteers.'
    });
  }

  let authUser;

  try {
    const response = await fetch(`${endpoint}/account`, {
      headers: {
        'X-Appwrite-Project': projectId,
        'X-Appwrite-JWT': jwt
      }
    });

    if (!response.ok) {
      return sendJson(res, 401, {
        error: 'Your sign-in could not be verified. Please sign in again.'
      });
    }

    authUser = await response.json();
  } catch {
    return sendJson(res, 503, {
      error: 'Could not verify your Moxie sign-in.'
    });
  }

  if (
    typeof authUser.$id !== 'string' ||
    typeof authUser.email !== 'string'
  ) {
    return sendJson(res, 401, {
      error: 'Your sign-in could not be verified. Please sign in again.'
    });
  }

  // --------------------------------------------------
  // APPWRITE SERVER HEADERS
  // --------------------------------------------------

  const headers = {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Content-Type': 'application/json'
  };

  // --------------------------------------------------
  // RESOLVE ORGANIZATION PROFILE
  // --------------------------------------------------

  let resolved;

  try {
    resolved = await resolveOrganizationProfile({
      endpoint,
      databaseId,
      headers,
      email: authUser.email
    });
  } catch (error) {
    const status = Number.isInteger(error?.statusCode)
      ? error.statusCode
      : 503;

    return sendJson(res, status, {
      error: error instanceof Error
        ? error.message
        : 'Could not verify the organization.'
    });
  }

  // --------------------------------------------------
  // VALIDATE IMPORT REQUEST
  // --------------------------------------------------

  const body = parseBody(req.body);

  if (
    !body ||
    !Array.isArray(body.volunteers) ||
    body.volunteers.length === 0
  ) {
    return sendJson(res, 400, {
      error: 'Upload a roster containing at least one volunteer.'
    });
  }

  if (body.volunteers.length > MAX_VOLUNTEERS) {
    return sendJson(res, 413, {
      error: `Import up to ${MAX_VOLUNTEERS} volunteers per upload.`
    });
  }

  // --------------------------------------------------
  // VALIDATE INDIVIDUAL VOLUNTEERS
  // --------------------------------------------------

  const hours = expiryHours();
  const results = new Array(body.volunteers.length);
  const seenEmails = new Set();
  const validVolunteers = [];

  for (
    let index = 0;
    index < body.volunteers.length;
    index += 1
  ) {
    const volunteer = body.volunteers[index] || {};

    const email = typeof volunteer.email === 'string'
      ? volunteer.email.trim().toLowerCase()
      : '';

    const name = typeof volunteer.name === 'string'
      ? volunteer.name.trim()
      : '';

    const row = Number.isSafeInteger(volunteer.row) &&
      volunteer.row > 0
      ? volunteer.row
      : index + 2;

    let error = '';

    if (!validEmail(email)) {
      error = 'Enter a valid email address.';
    } else if (!name || name.length > 150) {
      error = 'Name must contain 1–150 characters.';
    } else if (seenEmails.has(email)) {
      error = 'This email appears more than once in the uploaded file.';
    }

    if (email) seenEmails.add(email);

    if (error) {
      results[index] = { row, email, error };
    } else {
      validVolunteers.push({
        index,
        row,
        name,
        email
      });
    }
  }

  // --------------------------------------------------
  // CHECK EXISTING MOXIE ACCOUNTS
  // --------------------------------------------------

  const existingUsers = [];

  for (
    let offset = 0;
    offset < validVolunteers.length;
    offset += 50
  ) {
    const emails = validVolunteers
      .slice(offset, offset + 50)
      .map(volunteer => volunteer.email);

    try {
      existingUsers.push(
        ...await readActivationRows(
          endpoint,
          databaseId,
          'users',
          headers,
          [equalQuery('email', emails)],
          100
        )
      );
    } catch {
      return sendJson(res, 503, {
        error: 'Could not check for existing Moxie accounts. No invitations were sent.'
      });
    }
  }

  const nonVolunteerEmails = new Set(
    existingUsers
      .filter(user => user.role !== 'volunteer')
      .map(user => String(user.email).trim().toLowerCase())
  );

  const eligible = validVolunteers.filter(volunteer => {
    if (!nonVolunteerEmails.has(volunteer.email)) {
      return true;
    }

    results[volunteer.index] = {
      row: volunteer.row,
      email: volunteer.email,
      error: 'This email is already linked to an organization account.'
    };

    return false;
  });

  // --------------------------------------------------
  // CREATE ACTIVATION RECORDS
  // --------------------------------------------------

  const invites = await runWithConcurrency(
    eligible,
    ROW_CONCURRENCY,
    async volunteer => {
      try {
        return await createInviteRecord({
          endpoint,
          databaseId,
          headers,
          organization: resolved.organization,
          volunteer,
          appUrl: parsedAppUrl.origin,
          hours
        });
      } catch {
        results[volunteer.index] = {
          row: volunteer.row,
          email: volunteer.email,
          error: 'Could not save an activation invitation. Check the activation table configuration.'
        };

        return null;
      }
    }
  );

  // --------------------------------------------------
  // SEND GMAIL SMTP INVITATIONS
  // --------------------------------------------------

  const pendingEmails = invites.filter(Boolean);

  await runWithConcurrency(
    pendingEmails,
    EMAIL_CONCURRENCY,
    async invite => {
      try {
        await sendMoxieEmail(invite.message);

        results[invite.index] = {
          row: invite.row,
          email: invite.email,
          sent: true
        };
      } catch {
        // Invalidate the activation code if delivery fails.
        try {
          if (invite.activationRow?.$id) {
            await updateActivationRow(
              endpoint,
              databaseId,
              ACTIVATION_TABLE,
              invite.activationRow.$id,
              headers,
              { expires_at: new Date().toISOString() },
              invite.activationRow.$permissions
            );
          }
        } catch {
          // Do not expose internal server details.
        }

        results[invite.index] = {
          row: invite.row,
          email: invite.email,
          error: 'Invite email could not be sent. Check the Gmail SMTP settings and retry this row.'
        };
      }
    }
  );

  // --------------------------------------------------
  // RETURN IMPORT RESULTS
  // --------------------------------------------------

  return sendJson(res, 200, {
    sentCount: results.filter(result => result?.sent).length,
    failed: results.filter(result => !result?.sent),
    expiryHours: hours
  });
}
