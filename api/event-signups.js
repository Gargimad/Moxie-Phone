function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function rowUrl(endpoint, databaseId, tableId) {
  return `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`;
}

async function appwriteMessage(response) {
  try {
    const body = await response.json();
    return typeof body?.message === 'string' ? body.message.trim().slice(0, 240) : '';
  } catch {
    return '';
  }
}

async function listRows(url, headers, label) {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const message = await appwriteMessage(response);
    throw Object.assign(
      new Error(`${label}: Appwrite returned HTTP ${response.status}${message ? `: ${message}` : ''}.`),
      { statusCode: 503 }
    );
  }
  const result = await response.json();
  return result.rows || [];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST to sign up for an opportunity.' });
  }

  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  const databaseId = process.env.MOXIE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'moxie';
  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, { error: 'Volunteer signup is not configured on the server.' });
  }

  const jwt = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return sendJson(res, 401, { error: 'Sign in as a volunteer to register.' });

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
  console.log("Database ID: "+ databaseId)
  console.log("Endpoint: "+ endpoint)
  usersUrl.searchParams.append('queries[]', `equal("email", ${JSON.stringify([authUser.email.trim().toLowerCase()])})`);
  usersUrl.searchParams.append('limit', '1');
  
  let volunteer;
  try {
    volunteer = (await listRows(usersUrl, headers, 'Moxie account lookup failed'))[0];
  } catch (error) {
    return sendJson(res, error.statusCode || 503, { error: error.message || 'Could not verify your Moxie account.' });
  }
  if (!volunteer || volunteer.role !== 'volunteer' || !Number.isSafeInteger(volunteer.userID)) {
    return sendJson(res, 403, { error: 'Only a valid Moxie volunteer account can sign up.' });
  }

  const body = typeof req.body === 'string' ? (() => {
    try { return JSON.parse(req.body); } catch { return null; }
  })() : req.body;
  const opportunityID = Number(body?.opportunityID);
  const groupSize = Number(body?.groupSize);
  const groupName = typeof body?.groupName === 'string' ? body.groupName.trim() : '';
  const groupNotes = typeof body?.groupNotes === 'string' ? body.groupNotes.trim() : '';
  if (!Number.isSafeInteger(opportunityID) || opportunityID <= 0 ||
      !Number.isInteger(groupSize) || groupSize < 1 || groupSize > 50 ||
      groupName.length > 100 || groupNotes.length > 500) {
    return sendJson(res, 400, { error: 'Choose a valid opportunity, attendee count (1–50), group name (up to 100 characters), and notes (up to 500 characters).' });
  }

  const opportunitiesUrl = new URL(rowUrl(endpoint, databaseId, 'opportunities'));
  opportunitiesUrl.searchParams.append('queries[]', `equal("opportunityID", [${JSON.stringify(opportunityID)}])`);
  opportunitiesUrl.searchParams.append('limit', '1');
  try {
    const opportunities = await listRows(opportunitiesUrl, headers, 'Opportunity lookup failed');
    if (!opportunities.length) return sendJson(res, 404, { error: 'This opportunity no longer exists or is unavailable.' });
  } catch (error) {
    return sendJson(res, error.statusCode || 503, { error: error.message || 'Could not verify this opportunity.' });
  }

  const existingSignupUrl = new URL(rowUrl(endpoint, databaseId, 'event_signups'));
  existingSignupUrl.searchParams.append('queries[]', `equal("userID", [${JSON.stringify(volunteer.userID)}])`);
  existingSignupUrl.searchParams.append('queries[]', `equal("opportunityID", [${JSON.stringify(opportunityID)}])`);
  existingSignupUrl.searchParams.append('limit', '1');
  try {
    const existing = await listRows(existingSignupUrl, headers, 'Duplicate signup check failed');
    if (existing.length) return sendJson(res, 409, { error: 'You already have a signup for this opportunity.' });
  } catch (error) {
    return sendJson(res, error.statusCode || 503, { error: error.message || 'Could not check for an existing signup.' });
  }

  try {
    const response = await fetch(rowUrl(endpoint, databaseId, 'event_signups'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        rowId: 'unique()',
        data: {
          signupID: Date.now(),
          userID: volunteer.userID,
          opportunityID,
          status: 'registered',
          signup_time: new Date().toISOString(),
          hours_logged: 0,
          group_size: groupSize,
          group_name: groupName,
          group_notes: groupNotes
        },
        permissions: [
          `read("user:${authUser.$id}")`,
          `update("user:${authUser.$id}")`,
          `delete("user:${authUser.$id}")`
        ]
      })
    });
    if (!response.ok) {
      if (response.status === 409) return sendJson(res, 409, { error: 'You already have a signup for this opportunity.' });
      const message = await appwriteMessage(response);
      return sendJson(res, 503, {
        error: `Could not save your signup. Appwrite returned HTTP ${response.status}${message ? `: ${message}` : ''}. Check the event_signups fields, indexes, and API-key permissions.`
      });
    }
    return sendJson(res, 201, { signup: await response.json() });
  } catch {
    return sendJson(res, 503, { error: 'Could not save your signup because the Appwrite connection failed.' });
  }
}
