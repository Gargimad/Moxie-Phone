function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function rowUrl(endpoint, databaseId, tableId) {
  return `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`;
}

async function appwriteFailure(response) {
  let message = '';
  try {
    const body = await response.json();
    if (typeof body?.message === 'string') message = body.message.trim().slice(0, 240);
  } catch {
    // Appwrite may return a non-JSON error body; the HTTP status is still useful.
  }
  return message
    ? `Appwrite returned HTTP ${response.status}: ${message}`
    : `Appwrite returned HTTP ${response.status}.`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST to create an opportunity.' });
  }
  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  const databaseId = process.env.MOXIE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'moxie';
  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, { error: 'Organization event publishing is not configured on the server.' });
  }

  const jwt = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return sendJson(res, 401, { error: 'Sign in as an organization to create an event.' });

  let authUser;
  try {
    const response = await fetch(`${endpoint}/account`, {
      headers: { 'X-Appwrite-Project': projectId, 'X-Appwrite-JWT': jwt }
    });
    if (!response.ok) return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });
    authUser = await response.json();
  } catch {
    return sendJson(res, 503, { error: 'Could not verify your Moxie sign-in.' });
  }
  if (typeof authUser.$id !== 'string' || typeof authUser.email !== 'string') {
    return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });
  }

  const headers = {
    'X-Appwrite-Project': projectId,
    'X-Appwrite-Key': apiKey,
    'Content-Type': 'application/json'
  };
  const usersUrl = new URL(rowUrl(endpoint, databaseId, 'users'));
  usersUrl.searchParams.append('queries[]', `equal("email", ${JSON.stringify([authUser.email.trim().toLowerCase()])})`);
  usersUrl.searchParams.append('limit', '1');
  let moxieUser;
  try {
    const response = await fetch(usersUrl, { headers });
    if (!response.ok) {
      return sendJson(res, 503, { error: `Could not verify the Moxie organization profile. ${await appwriteFailure(response)}` });
    }
    moxieUser = (await response.json()).rows?.[0];
  } catch {
    return sendJson(res, 503, { error: 'Could not verify the Moxie organization profile.' });
  }
  if (!moxieUser || moxieUser.role !== 'org') {
    return sendJson(res, 403, { error: 'Only organization accounts can create volunteer events.' });
  }
  if (!Number.isSafeInteger(moxieUser.userID)) {
    return sendJson(res, 403, { error: 'Your Moxie organization record has no valid numeric userID. Contact support to repair it.' });
  }

  const body = typeof req.body === 'string' ? (() => {
    try { return JSON.parse(req.body); } catch { return null; }
  })() : req.body;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  const category = typeof body?.category === 'string' ? body.category.trim() : '';
  const city = typeof body?.city === 'string' ? body.city.trim() : '';
  const state = typeof body?.state === 'string' ? body.state.trim() : '';
  const eventDate = typeof body?.eventDate === 'string' ? body.eventDate.trim() : '';
  const isRemote = body?.isRemote === true;
  const validEventDate = !eventDate || (
    /^\d{4}-\d{2}-\d{2}$/.test(eventDate) &&
    !Number.isNaN(Date.parse(eventDate)) &&
    new Date(eventDate).toISOString().slice(0, 10) === eventDate
  );
  if (!title || title.length > 150 || !description || description.length > 5000 ||
      !category || category.length > 80 || city.length > 120 || state.length > 80 ||
      !validEventDate) {
    return sendJson(res, 400, { error: 'Enter a title, description, and category. Check the field lengths and event date.' });
  }

  let organizationId = moxieUser.userID;
  try {
    const orgUrl = new URL(rowUrl(endpoint, databaseId, 'organizations'));
    orgUrl.searchParams.append('queries[]', `equal("userID", [${JSON.stringify(moxieUser.userID)}])`);
    orgUrl.searchParams.append('limit', '1');
    const response = await fetch(orgUrl, { headers });
    if (!response.ok) {
      return sendJson(res, 503, { error: `Could not read the organization profile. ${await appwriteFailure(response)}` });
    }
    const organization = (await response.json()).rows?.[0];
    if (organization?.orgID != null) organizationId = organization.orgID;
  } catch {
    return sendJson(res, 503, { error: 'Could not read the organization profile. Check the server Appwrite connection and API-key permissions.' });
  }

  try {
    const response = await fetch(rowUrl(endpoint, databaseId, 'opportunities'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        rowId: 'unique()',
        data: {
          opportunityID: Date.now(),
          orgID: organizationId,
          title,
          description,
          category,
          city: isRemote ? 'Remote' : city,
          state: isRemote ? '' : state,
          ...(eventDate ? { event_date: eventDate } : {}),
          is_remote: isRemote ? 1 : 0,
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
      return sendJson(res, 503, { error: `Could not publish the event. ${await appwriteFailure(response)}` });
    }
    return sendJson(res, 201, { opportunity: await response.json() });
  } catch {
    return sendJson(res, 503, { error: 'Could not publish the event because the Appwrite server connection failed. Check the server endpoint and try again.' });
  }
}
