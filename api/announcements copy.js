import { resolveOrganizationProfile, sendOrganizationError } from '../server/moxie-organization.js';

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

function rowsUrl(endpoint, databaseId, tableId, queries = [], limit = 300) {
  const url = new URL(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`);
  for (const query of queries) url.searchParams.append('queries[]', query);
  url.searchParams.append('limit', String(limit));
  return url;
}

function equalQuery(attribute, values) {
  return JSON.stringify({ method: 'equal', attribute, values });
}

async function appwriteError(response) {
  let detail = '';
  try {
    const result = await response.json();
    if (typeof result?.message === 'string') detail = result.message.trim().slice(0, 240);
  } catch {
    // Keep the HTTP status when Appwrite returns a non-JSON error.
  }
  return `Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`;
}

function notificationOwnerId(user) {
  const ownerIds = new Set((Array.isArray(user.$permissions) ? user.$permissions : [])
    .map(permission => /^read\("user:([^"]+)"\)$/.exec(permission)?.[1])
    .filter(Boolean));
  return ownerIds.size === 1 ? [...ownerIds][0] : null;
}

async function notifyOrganizationMembers({ endpoint, databaseId, headers, organization, announcement }) {
  const membershipsResponse = await fetch(rowsUrl(endpoint, databaseId, 'org_members', [
    equalQuery('orgID', [organization.orgID])
  ]), { headers });
  if (!membershipsResponse.ok) throw new Error(await appwriteError(membershipsResponse));
  const memberships = (await membershipsResponse.json()).rows || [];
  const invalidMemberships = memberships.filter(member => !Number.isSafeInteger(member.userID)).length;
  const userIDs = [...new Set(memberships
    .map(member => member.userID)
    .filter(userID => Number.isSafeInteger(userID)))];
  if (!userIDs.length) {
    return { notificationsSent: 0, notificationWarning: invalidMemberships
      ? `Announcement published, but ${invalidMemberships} organization membership(s) have invalid user IDs.`
      : '' };
  }

  const usersResponse = await fetch(rowsUrl(endpoint, databaseId, 'users', [
    equalQuery('userID', userIDs)
  ], userIDs.length), { headers });
  if (!usersResponse.ok) throw new Error(await appwriteError(usersResponse));
  const users = (await usersResponse.json()).rows || [];
  const usersById = new Map(users.map(user => [user.userID, user]));
  let notificationsSent = 0;
  let failedNotifications = 0;
  let failureReason = '';

  for (const userID of userIDs) {
    const ownerId = notificationOwnerId(usersById.get(userID) || {});
    if (!ownerId) {
      failedNotifications++;
      if (!failureReason) failureReason = 'a member users row is missing a unique owner read permission';
      continue;
    }

    try {
      const response = await fetch(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/notifications/rows`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rowId: 'unique()',
          data: {
            notificationID: Date.now() + notificationsSent + failedNotifications,
            userID,
            message: `${organization.org_name || 'An organization'} posted an announcement: ${announcement.title}`,
            type: 'Announcement',
            created_at: new Date().toISOString()
          },
          permissions: [
            `read("user:${ownerId}")`,
            `update("user:${ownerId}")`,
            `delete("user:${ownerId}")`
          ]
        })
      });
      if (!response.ok) {
        failedNotifications++;
        if (!failureReason) failureReason = await appwriteError(response);
        continue;
      }
      notificationsSent++;
    } catch {
      failedNotifications++;
      if (!failureReason) failureReason = 'the Appwrite connection failed';
    }
  }

  const failedCount = failedNotifications + invalidMemberships;
  return {
    notificationsSent,
    notificationWarning: failedCount
      ? `Announcement published and notifications sent to ${notificationsSent} member(s), but ${failedCount} member notification(s) could not be delivered (${failureReason || 'invalid organization membership data'}). Check the users and notifications table permissions and schema.`
      : ''
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST to publish an announcement.' });
  }

  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  const databaseId = process.env.MOXIE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'moxie';
  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, { error: 'Announcement publishing is not configured on the server.' });
  }

  const authorization = req.headers.authorization || '';
  const jwt = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!jwt) return sendJson(res, 401, { error: 'Sign in as an organization to publish an announcement.' });

  let authUser;
  try {
    const response = await fetch(`${endpoint}/account`, {
      headers: { 'X-Appwrite-Project': projectId, 'X-Appwrite-JWT': jwt }
    });
    if (!response.ok) return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });
    authUser = await response.json();
  } catch {
    return sendJson(res, 503, { error: 'Could not verify your Moxie sign-in. Please try again.' });
  }
  if (typeof authUser.email !== 'string' || typeof authUser.$id !== 'string') {
    return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });
  }

  const body = typeof req.body === 'string' ? (() => {
    try { return JSON.parse(req.body); } catch { return null; }
  })() : req.body;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const content = typeof body?.body === 'string' ? body.body.trim() : '';
  if (!title || title.length > 120 || !content || content.length > 2000) {
    return sendJson(res, 400, { error: 'Add a title (up to 120 characters) and message (up to 2,000 characters).' });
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
    return sendOrganizationError(res, error, 'Could not resolve the organization profile.');
  }

  try {
    const response = await fetch(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/announcements/rows`, {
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
    });
    if (!response.ok) {
      let detail = '';
      try {
        const result = await response.json();
        if (typeof result?.message === 'string') detail = result.message.trim().slice(0, 240);
      } catch {
        // Keep the HTTP status when Appwrite returns a non-JSON error.
      }
      return sendJson(res, 503, {
        error: `Could not publish the announcement. Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}. Check the announcements schema and API-key permissions.`
      });
    }
    const announcement = await response.json();
    let delivery = {
      notificationsSent: 0,
      notificationWarning: ''
    };
    try {
      delivery = await notifyOrganizationMembers({
        endpoint,
        databaseId,
        headers,
        organization,
        announcement: { ...announcement, title }
      });
    } catch {
      delivery.notificationWarning = 'Announcement published, but member notifications could not be sent. Check the server API key access to org_members, users, and notifications.';
    }
    return sendJson(res, 201, { announcement, ...delivery });
  } catch {
    return sendJson(res, 503, { error: 'Could not publish the announcement. Please try again.' });
  }
}
