
import {
  resolveOrganizationProfile,
  sendOrganizationError,
  equalQuery
} from '../server/moxie-organization.js';

function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function appwriteHeaders(projectId, apiKey) {
  return {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Content-Type': 'application/json'
  };
}

function rowsUrl(endpoint, databaseId, tableId, queries = [], limit = 100) {
  const url = new URL(
    `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`
  );

  for (const query of queries) {
    url.searchParams.append('queries[]', query);
  }

  url.searchParams.set('limit', String(limit));
  return url;
}

async function getRows(url, headers, label) {
  const response = await fetch(url, { headers });

  if (!response.ok) {
    let detail = '';

    try {
      detail = (await response.json()).message || '';
    } catch {
      // Ignore non-JSON error responses.
    }

    throw new Error(
      `${label}: Appwrite returned HTTP ${response.status}` +
      (detail ? `: ${detail}` : '')
    );
  }

  const result = await response.json();
  return Array.isArray(result.rows) ? result.rows : [];
}

async function getAppwriteAccountId(endpoint, headers, member) {
  const email = typeof member.email === 'string'
    ? member.email.trim().toLowerCase()
    : '';

  if (!email) {
    throw new Error(
      `Member ${member.userID} has no email address linked to their Moxie account.`
    );
  }

  // Resolve the real Appwrite Auth user ID from the member's email.
  // Do not infer it from the Moxie row's $permissions: migrated rows may
  // have incomplete permissions even though the Auth account exists.
  const url = new URL(`${endpoint}/users`);
  url.searchParams.append('queries[]', equalQuery('email', [email]));
  url.searchParams.set('limit', '2');

  const response = await fetch(url, { headers });

  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.json()).message || '';
    } catch {
      // Ignore non-JSON error responses.
    }

    throw new Error(
      `Could not resolve the Appwrite account for member ${member.userID}` +
      (response.status === 401 || response.status === 403
        ? '. The server API key needs the users.read scope.'
        : `: Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
    );
  }

  const result = await response.json();
  const matches = Array.isArray(result.users)
    ? result.users.filter(user =>
        typeof user.$id === 'string' &&
        typeof user.email === 'string' &&
        user.email.trim().toLowerCase() === email
      )
    : [];

  if (matches.length !== 1) {
    throw new Error(
      matches.length === 0
        ? `No Appwrite Auth account matches ${email} for Moxie member ${member.userID}.`
        : `More than one Appwrite Auth account matched ${email}; member ${member.userID} was not notified.`
    );
  }

  return matches[0].$id;
}

async function createNotification({
  endpoint,
  databaseId,
  headers,
  member,
  ownerId,
  organizationName,
  title
}) {
  const permissions = [
    `read("user:${ownerId}")`,
    `update("user:${ownerId}")`,
    `delete("user:${ownerId}")`
  ];

  const now = new Date().toISOString();

  const response = await fetch(
    `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/notifications/rows`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        rowId: 'unique()',
        data: {
          notificationID: Date.now() + Math.floor(Math.random() * 100000),
          userID: member.userID,
          message: `${organizationName} posted an announcement: ${title}`,
          type: 'Announcement',
          created_at: now,
          read_at: ''
        },
        permissions
      })
    }
  );

  if (!response.ok) {
    let detail = '';

    try {
      detail = (await response.json()).message || '';
    } catch {
      // Ignore non-JSON error responses.
    }

    throw new Error(
      `Could not create notification for member ${member.userID}` +
      (detail ? `: ${detail}` : '')
    );
  }

  return response.json();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');

    return sendJson(res, 405, {
      error: 'Use POST to publish an announcement.'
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
      error: 'Announcement publishing is not configured on the server.'
    });
  }

  const authorization = req.headers.authorization || '';
  const jwt = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : '';

  if (!jwt) {
    return sendJson(res, 401, {
      error: 'Sign in as an organization to publish an announcement.'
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
      error: 'Could not verify your Moxie sign-in. Please try again.'
    });
  }

  if (
    typeof authUser.email !== 'string' ||
    typeof authUser.$id !== 'string'
  ) {
    return sendJson(res, 401, {
      error: 'Your sign-in could not be verified. Please sign in again.'
    });
  }

  const body = typeof req.body === 'string'
    ? (() => {
        try {
          return JSON.parse(req.body);
        } catch {
          return null;
        }
      })()
    : req.body;

  const title = typeof body?.title === 'string'
    ? body.title.trim()
    : '';

  const content = typeof body?.body === 'string'
    ? body.body.trim()
    : '';

  if (
    !title ||
    title.length > 120 ||
    !content ||
    content.length > 2000
  ) {
    return sendJson(res, 400, {
      error: 'Add a title (up to 120 characters) and message (up to 2,000 characters).'
    });
  }

  const headers = appwriteHeaders(projectId, apiKey);

  let organization;

  try {
    ({ organization } = await resolveOrganizationProfile({
      endpoint,
      databaseId,
      headers,
      email: authUser.email
    }));
  } catch (error) {
    return sendOrganizationError(
      res,
      error,
      'Could not resolve the organization profile.'
    );
  }

  let announcement;

  try {
    const response = await fetch(
      `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/announcements/rows`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rowId: 'unique()',
          data: {
            announcementID: Date.now(),
            orgID: organization.orgID,
            title,
            body: content,
            created_at: new Date().toISOString()
          },
          permissions: [
            'read("users")',
            `update("user:${authUser.$id}")`,
            `delete("user:${authUser.$id}")`
          ]
        })
      }
    );

    if (!response.ok) {
      let detail = '';

      try {
        const result = await response.json();
        if (typeof result?.message === 'string') {
          detail = result.message.trim().slice(0, 240);
        }
      } catch {
        // Ignore non-JSON errors.
      }

      return sendJson(res, 503, {
        error:
          `Could not publish the announcement. Appwrite returned HTTP ${response.status}` +
          (detail ? `: ${detail}` : '') +
          '. Check the announcements schema and API-key permissions.'
      });
    }

    announcement = await response.json();
  } catch {
    return sendJson(res, 503, {
      error: 'Could not publish the announcement. Please try again.'
    });
  }

  let notificationsSent = 0;
  let membersFound = 0;
  const warnings = [];

  try {
    const memberships = await getRows(
      rowsUrl(
        endpoint,
        databaseId,
        'org_members',
        [equalQuery('orgID', [organization.orgID])],
        300
      ),
      headers,
      'Organization member lookup failed'
    );

    // Deduplicate memberships so each volunteer receives one alert.
    const invalidMemberships = memberships.filter(
      membership => !Number.isSafeInteger(membership.userID)
    ).length;

    const memberUserIDs = [...new Set(
      memberships
        .map(membership => membership.userID)
        .filter(userID => Number.isSafeInteger(userID))
    )];

    membersFound = memberUserIDs.length;

    if (invalidMemberships) {
      warnings.push(`${invalidMemberships} organization membership row(s) have an invalid userID.`);
    }

    const organizationName =
      organization.org_name || organization.name || 'Your organization';

    for (const userID of memberUserIDs) {
      try {
        const userRows = await getRows(
          rowsUrl(
            endpoint,
            databaseId,
            'users',
            [equalQuery('userID', [userID])],
            2
          ),
          headers,
          `User lookup failed for member ${userID}`
        );

        const member = userRows.find(row => row.userID === userID);

        if (!member) {
          warnings.push(`Could not find the Moxie user record for member ${userID}.`);
          continue;
        }

        const ownerId = await getAppwriteAccountId(
          endpoint,
          headers,
          member
        );

        await createNotification({
          endpoint,
          databaseId,
          headers,
          member,
          ownerId,
          organizationName,
          title
        });

        notificationsSent++;
      } catch (error) {
        warnings.push(
          error instanceof Error
            ? error.message
            : `Could not notify member ${userID}.`
        );
      }
    }

    if (memberUserIDs.length === 0 && invalidMemberships === 0) {
      warnings.push(
        'No volunteers are currently listed as members of this organization, so no notifications were sent.'
      );
    }
  } catch (error) {
    warnings.push(
      error instanceof Error
        ? error.message
        : 'Could not retrieve organization members.'
    );
  }

  return sendJson(res, 201, {
    announcement,
    membersFound,
    notificationsSent,
    notificationWarning: warnings.join(' ')
  });
}
