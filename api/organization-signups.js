import { resolveOrganizationProfile, sendOrganizationError } from '../server/moxie-organization.js';

function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function rowUrl(endpoint, databaseId, tableId, queries, limit = 300) {
  const url = new URL(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`);
  for (const query of queries) url.searchParams.append('queries[]', query);
  url.searchParams.append('limit', String(limit));
  return url;
}

async function appwriteMessage(response) {
  try {
    const body = await response.json();
    return typeof body?.message === 'string' ? body.message.trim().slice(0, 240) : '';
  } catch {
    return '';
  }
}

async function readRows(url, headers, label) {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const message = await appwriteMessage(response);
    throw new Error(`${label}: Appwrite returned HTTP ${response.status}${message ? `: ${message}` : ''}.`);
  }
  const result = await response.json();
  return result.rows || [];
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Use GET to list signups for your organization.' });
  }

  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  const databaseId = process.env.MOXIE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'moxie';
  const apiKey = process.env.MOXIE_SERVER_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    return sendJson(res, 503, { error: 'Organization signup reporting is not configured on the server.' });
  }

  const jwt = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return sendJson(res, 401, { error: 'Sign in as an organization to view event signups.' });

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
  let resolved;
  try {
    resolved = await resolveOrganizationProfile({ endpoint, databaseId, headers, email: authUser.email });
  } catch (error) {
    return sendOrganizationError(res, error, 'Could not resolve the organization profile.');
  }

  let opportunities;
  try {
    opportunities = await readRows(
      rowUrl(endpoint, databaseId, 'opportunities', [`equal("orgID", [${JSON.stringify(resolved.organization.orgID)}])`]),
      headers,
      'Organization opportunity lookup failed'
    );
  } catch (error) {
    return sendJson(res, 503, { error: error instanceof Error ? error.message : 'Could not read organization opportunities.' });
  }

  const opportunityIDs = [...new Set(opportunities
    .map(opportunity => opportunity.opportunityID)
    .filter(opportunityID => Number.isSafeInteger(opportunityID)))];
  if (!opportunityIDs.length) return sendJson(res, 200, { signups: [] });

  let signups;
  try {
    signups = await readRows(
      rowUrl(endpoint, databaseId, 'event_signups', [`equal("opportunityID", ${JSON.stringify(opportunityIDs)})`]),
      headers,
      'Organization event signup lookup failed'
    );
  } catch (error) {
    return sendJson(res, 503, { error: error instanceof Error ? error.message : 'Could not read organization event signups.' });
  }

  const ownedOpportunityIDs = new Set(opportunityIDs.map(String));
  return sendJson(res, 200, {
    signups: signups
      .filter(signup => ownedOpportunityIDs.has(String(signup.opportunityID)))
      .map(signup => ({
        signupID: signup.signupID,
        opportunityID: signup.opportunityID,
        group_size: Number.isSafeInteger(signup.group_size) && signup.group_size > 0 ? signup.group_size : 1,
        group_name: typeof signup.group_name === 'string' ? signup.group_name : '',
        group_notes: typeof signup.group_notes === 'string' ? signup.group_notes : '',
        hours_logged: Number.isFinite(signup.hours_logged) && signup.hours_logged > 0 ? signup.hours_logged : 0,
        signup_time: signup.signup_time,
        status: signup.status
      }))
  });
}
