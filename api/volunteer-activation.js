import { randomInt } from 'node:crypto';
import { equalQuery } from '../server/moxie-organization.js';
import {
  activationCodeMatches,
  createActivationRow,
  hashActivationCode,
  readActivationRows,
  updateActivationRow,
  validEmail
} from '../server/volunteer-activation.js';

const ACTIVATION_TABLE = 'volunteer_activation_codes';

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

async function verifyActivation({ endpoint, databaseId, headers, email, code }) {
  if (!validEmail(email) || typeof code !== 'string' || !/^[0-9]{8}$/.test(code.trim())) {
    return null;
  }

  const rows = await readActivationRows(
    endpoint,
    databaseId,
    ACTIVATION_TABLE,
    headers,
    [equalQuery('code_hash', [hashActivationCode(email, code)])],
    2
  );

  const now = Date.now();

  return rows.find(row =>
    typeof row.email === 'string' &&
    row.email.trim().toLowerCase() === email.trim().toLowerCase() &&
    !row.used_at &&
    typeof row.expires_at === 'string' &&
    Date.parse(row.expires_at) > now &&
    activationCodeMatches(email, code, row.code_hash)
  ) || null;
}

async function authenticate(req, endpoint, projectId) {
  const jwt = (req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '')
    .trim();

  if (!jwt) return null;

  const response = await fetch(`${endpoint}/account`, {
    headers: {
      'X-Appwrite-Project': projectId,
      'X-Appwrite-JWT': jwt
    }
  });

  if (!response.ok) return null;

  const user = await response.json();

  return typeof user.$id === 'string' && typeof user.email === 'string'
    ? user
    : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');

    return sendJson(res, 405, {
      error: 'Use POST to verify or complete volunteer activation.'
    });
  }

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

  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, {
      error: 'Volunteer activation is not configured on the server.'
    });
  }

  const body = parseBody(req.body);

  if (!body || !['verify', 'complete'].includes(body.action)) {
    return sendJson(res, 400, {
      error: 'Choose a valid activation action.'
    });
  }

  const email = typeof body.email === 'string'
    ? body.email.trim().toLowerCase()
    : '';

  const code = typeof body.code === 'string'
    ? body.code.trim()
    : '';

  const headers = {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Content-Type': 'application/json'
  };

  // Step 1: Verify the invitation code.
  if (body.action === 'verify') {
    try {
      const activation = await verifyActivation({
        endpoint,
        databaseId,
        headers,
        email,
        code
      });

      if (!activation) {
        return sendJson(res, 400, {
          error: 'That email and activation code do not match an active invitation.'
        });
      }

      // Name is collected in the activation form, not from the activation table.
      return sendJson(res, 200, {
        verified: true,
        email
      });
    } catch (error) {
      return sendJson(res, 503, {
        error: error instanceof Error
          ? error.message
          : 'Could not verify the activation code.'
      });
    }
  }

  // Step 2: Authenticate the newly created volunteer account.
  let authUser;

  try {
    authUser = await authenticate(req, endpoint, projectId);
  } catch {
    return sendJson(res, 503, {
      error: 'Could not verify your Moxie sign-in.'
    });
  }

  if (!authUser) {
    return sendJson(res, 401, {
      error: 'Sign in to complete volunteer activation.'
    });
  }

  if (authUser.email.trim().toLowerCase() !== email) {
    return sendJson(res, 403, {
      error: 'Sign in with the email address that received this invitation.'
    });
  }

  try {
    const activation = await verifyActivation({
      endpoint,
      databaseId,
      headers,
      email,
      code
    });

    if (!activation) {
      return sendJson(res, 400, {
        error: 'That email and activation code do not match an active invitation.'
      });
    }

    // Find the Moxie volunteer profile created by the bootstrap Function.
    const users = await readActivationRows(
      endpoint,
      databaseId,
      'users',
      headers,
      [equalQuery('email', [email])],
      2
    );

    const user = users.find(item => item.role === 'volunteer');

    if (
      !user ||
      !Number.isSafeInteger(user.userID) ||
      !Number.isSafeInteger(activation.orgID)
    ) {
      return sendJson(res, 409, {
        error: 'The volunteer Moxie profile has not been created yet. Try activating again.'
      });
    }

    // Add the volunteer to the organization if they are not already a member.
    const memberships = await readActivationRows(
      endpoint,
      databaseId,
      'org_members',
      headers,
      [
        equalQuery('orgID', [activation.orgID]),
        equalQuery('userID', [user.userID])
      ],
      2
    );

    if (memberships.length === 0) {
      const owner = `user:${authUser.$id}`;

      await createActivationRow(
        endpoint,
        databaseId,
        'org_members',
        headers,
        {
          memberID: randomInt(100000000, 999999999),
          userID: user.userID,
          orgID: activation.orgID,
          member_role: 'member'
        },
        [
          `read("${owner}")`,
          `update("${owner}")`,
          `delete("${owner}")`
        ]
      );
    }

    // Mark the Moxie profile as email-verified.
    await updateActivationRow(
      endpoint,
      databaseId,
      'users',
      user.$id,
      headers,
      { email_verified: 1 },
      user.$permissions
    );

    // Mark the invitation code as used.
    await updateActivationRow(
      endpoint,
      databaseId,
      ACTIVATION_TABLE,
      activation.$id,
      headers,
      { used_at: new Date().toISOString() },
      activation.$permissions
    );

    return sendJson(res, 200, { activated: true });
  } catch (error) {
    return sendJson(res, 503, {
      error: error instanceof Error
        ? error.message
        : 'Could not complete volunteer activation.'
    });
  }
}