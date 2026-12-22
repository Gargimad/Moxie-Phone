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
    // Keep the HTTP status when Appwrite returns a non-JSON error.
  }
  return message
    ? `Appwrite returned HTTP ${response.status}: ${message}`
    : `Appwrite returned HTTP ${response.status}.`;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Use GET to list your organization members.' });
  }

  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  const databaseId = process.env.MOXIE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'moxie';
  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, { error: 'Organization member lookup is not configured on the server.' });
  }

  const jwt = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return sendJson(res, 401, { error: 'Sign in as an organization to view its members.' });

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
  if (!moxieUser || moxieUser.role !== 'org' || !Number.isSafeInteger(moxieUser.userID)) {
    return sendJson(res, 403, { error: 'Only a valid Moxie organization account can view its members.' });
  }

  const organizationUrl = new URL(rowUrl(endpoint, databaseId, 'organizations'));
  organizationUrl.searchParams.append('queries[]', `equal("userID", [${JSON.stringify(moxieUser.userID)}])`);
  organizationUrl.searchParams.append('limit', '1');

  let organization;
  try {
    const response = await fetch(organizationUrl, { headers });
    if (!response.ok) {
      return sendJson(res, 503, { error: `Could not read the organization profile. ${await appwriteFailure(response)}` });
    }
    organization = (await response.json()).rows?.[0];
  } catch {
    return sendJson(res, 503, { error: 'Could not read the organization profile.' });
  }
  if (!organization || !Number.isSafeInteger(organization.orgID)) {
    return sendJson(res, 404, { error: 'This account has no organization profile with a valid orgID.' });
  }

  const membersUrl = new URL(rowUrl(endpoint, databaseId, 'org_members'));
  membersUrl.searchParams.append('queries[]', `equal("orgID", [${JSON.stringify(organization.orgID)}])`);
  membersUrl.searchParams.append('limit', '300');

  let memberships;
  try {
    const response = await fetch(membersUrl, { headers });
    if (!response.ok) {
      return sendJson(res, 503, { error: `Could not read organization memberships. ${await appwriteFailure(response)}` });
    }
    memberships = (await response.json()).rows || [];
  } catch {
    return sendJson(res, 503, { error: 'Could not read organization memberships.' });
  }

  const userIDs = [...new Set(memberships
    .map(member => member.userID)
    .filter(userID => Number.isSafeInteger(userID)))];
  if (!userIDs.length) return sendJson(res, 200, { members: [] });

  const profilesUrl = new URL(rowUrl(endpoint, databaseId, 'volunteer_profiles'));
  profilesUrl.searchParams.append('queries[]', `equal("userID", ${JSON.stringify(userIDs)})`);
  profilesUrl.searchParams.append('limit', String(Math.min(userIDs.length, 300)));

  let profiles;
  try {
    const response = await fetch(profilesUrl, { headers });
    if (!response.ok) {
      return sendJson(res, 503, { error: `Could not read joined volunteer names. ${await appwriteFailure(response)}` });
    }
    profiles = (await response.json()).rows || [];
  } catch {
    return sendJson(res, 503, { error: 'Could not read joined volunteer names.' });
  }

  const namesByUserID = new Map(profiles.map(profile => [
    profile.userID,
    [profile.first_name, profile.last_name].filter(value => typeof value === 'string' && value.trim()).join(' ').trim()
  ]));
  const members = memberships.map(member => ({
    id: String(member.memberID ?? member.$id),
    name: namesByUserID.get(member.userID) || 'Volunteer'
  }));
  return sendJson(res, 200, { members });
}
