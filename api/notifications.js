import { equalQuery } from '../server/moxie-organization.js';

function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function rowsUrl(
  endpoint,
  databaseId,
  tableId,
  queries = [],
  limit = 100
) {
  const url = new URL(
    `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`
  );

  for (const query of queries) {
    url.searchParams.append('queries[]', query);
  }

  url.searchParams.set('limit', String(limit));

  return url;
}

async function appwriteError(response) {
  try {
    const body = await response.json();

    return typeof body?.message === 'string'
      ? body.message.trim().slice(0, 240)
      : '';
  } catch {
    return '';
  }
}

async function verifyRequest(req, endpoint, projectId) {
  const jwt = (req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '')
    .trim();

  if (!jwt) {
    return {
      error: {
        status: 401,
        message: 'Sign in to view your notifications.'
      }
    };
  }

  try {
    const response = await fetch(`${endpoint}/account`, {
      headers: {
        'X-Appwrite-Project': projectId,
        'X-Appwrite-JWT': jwt
      }
    });

    if (!response.ok) {
      return {
        error: {
          status: 401,
          message: 'Your sign-in could not be verified. Please sign in again.'
        }
      };
    }

    const authUser = await response.json();

    if (
      typeof authUser.$id !== 'string' ||
      typeof authUser.email !== 'string'
    ) {
      return {
        error: {
          status: 401,
          message: 'Your sign-in could not be verified. Please sign in again.'
        }
      };
    }

    return { authUser };
  } catch {
    return {
      error: {
        status: 503,
        message: 'Could not verify your sign-in. Please try again.'
      }
    };
  }
}

async function appwriteFetch(url, options, label) {
  const response = await fetch(url, options);

  if (!response.ok) {
    const detail = await appwriteError(response);

    throw Object.assign(
      new Error(
        `${label}: Appwrite returned HTTP ${response.status}` +
        (detail ? `: ${detail}` : '')
      ),
      { statusCode: response.status }
    );
  }

  return response.status === 204
    ? null
    : response.json();
}

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');

    return sendJson(res, 405, {
      error: 'Use GET to retrieve notifications or PATCH to mark one as read.'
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
      error: 'Notifications are not configured on the server.'
    });
  }

  const verified = await verifyRequest(
    req,
    endpoint,
    projectId
  );

  if (verified.error) {
    return sendJson(
      res,
      verified.error.status,
      { error: verified.error.message }
    );
  }

  const headers = {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Content-Type': 'application/json'
  };

  // Resolve the authenticated Appwrite account to its Moxie userID.
  let moxieUser;

  try {
    const users = await appwriteFetch(
      rowsUrl(
        endpoint,
        databaseId,
        'users',
        [
          equalQuery(
            'email',
            [verified.authUser.email.trim().toLowerCase()]
          )
        ],
        2
      ),
      { headers },
      'Moxie account lookup failed'
    );

    moxieUser = users.rows?.find(
      row => row.$id && Number.isSafeInteger(row.userID)
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: error.message || 'Could not find your Moxie account.'
    });
  }

  if (!moxieUser) {
    return sendJson(res, 404, {
      error: 'Your signed-in account is not linked to a Moxie user record.'
    });
  }

  // GET: retrieve only the current user's notifications.
  if (req.method === 'GET') {
    try {
      const notifications = await appwriteFetch(
        rowsUrl(
          endpoint,
          databaseId,
          'notifications',
          [
            equalQuery('userID', [moxieUser.userID])
          ],
          100
        ),
        { headers },
        'Notification lookup failed'
      );

      const rows = notifications.rows || [];

      rows.sort((a, b) =>
        String(b.created_at || b.$createdAt || '')
          .localeCompare(
            String(a.created_at || a.$createdAt || '')
          )
      );

      return sendJson(res, 200, {
        notifications: rows
      });
    } catch (error) {
      return sendJson(res, 503, {
        error: error.message || 'Could not retrieve your notifications.'
      });
    }
  }

  // PATCH: mark one notification as read.
  const body = typeof req.body === 'string'
    ? (() => {
        try {
          return JSON.parse(req.body);
        } catch {
          return null;
        }
      })()
    : req.body;

  const rowId =
    typeof body?.rowId === 'string'
      ? body.rowId.trim()
      : '';

  if (!rowId) {
    return sendJson(res, 400, {
      error: 'A notification row ID is required.'
    });
  }

  try {
    const notificationUrl = new URL(
      `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/notifications/rows/${encodeURIComponent(rowId)}`
    );

    // First verify that this notification belongs to the
    // currently authenticated Moxie user.
    const row = await appwriteFetch(
      notificationUrl,
      { headers },
      'Notification lookup failed'
    );

    if (!row || row.userID !== moxieUser.userID) {
      return sendJson(res, 404, {
        error: 'That notification was not found for your account.'
      });
    }

    // Do not overwrite an existing read timestamp.
    if (
      typeof row.read_at === 'string' &&
      row.read_at.trim()
    ) {
      return sendJson(res, 200, {
        notification: row
      });
    }

    const updated = await appwriteFetch(
      notificationUrl,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          data: {
            read_at: new Date().toISOString()
          }
        })
      },
      'Mark notification read failed'
    );

    return sendJson(res, 200, {
      notification: updated
    });
  } catch (error) {
    return sendJson(res, 503, {
      error:
        error.message ||
        'Could not mark this notification as read.'
    });
  }
}