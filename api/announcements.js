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
    return sendJson(res, 201, { announcement });
  } catch {
    return sendJson(res, 503, { error: 'Could not publish the announcement. Please try again.' });
  }
}
