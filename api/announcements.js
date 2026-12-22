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
  const usersUrl = new URL(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/users/rows`);
  usersUrl.searchParams.append('queries[]', `equal("email", ${JSON.stringify([authUser.email.trim().toLowerCase()])})`);
  usersUrl.searchParams.append('limit', '1');

  let moxieUser;
  try {
    const response = await fetch(usersUrl, { headers });
    if (!response.ok) {
      console.error(`Announcement author lookup failed with status ${response.status}.`);
      return sendJson(res, 503, { error: 'Could not verify your Moxie organization account.' });
    }
    const result = await response.json();
    moxieUser = result.rows?.[0];
  } catch {
    return sendJson(res, 503, { error: 'Could not verify your Moxie organization account.' });
  }

  if (!moxieUser || moxieUser.role !== 'org') {
    return sendJson(res, 403, { error: 'Only organization accounts can publish announcements.' });
  }

  try {
    const response = await fetch(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/announcements/rows`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        rowId: 'unique()',
        data: {
          announcementID: Date.now(),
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
      console.error(`Announcement create failed with status ${response.status}.`);
      return sendJson(res, 503, { error: 'Could not publish the announcement. Check the announcements table schema and server permissions.' });
    }
    const announcement = await response.json();
    return sendJson(res, 201, { announcement });
  } catch {
    return sendJson(res, 503, { error: 'Could not publish the announcement. Please try again.' });
  }
}
