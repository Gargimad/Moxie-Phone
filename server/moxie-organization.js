import { Query } from 'appwrite';

function rowsUrl(endpoint, databaseId, tableId, queries, limit = 1) {
  const url = new URL(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`);
  for (const query of queries) url.searchParams.append('queries[]', query);
  url.searchParams.append('limit', String(limit));
  return url;
}

export function equalQuery(attribute, values) {
  return Query.equal(attribute, values);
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
  let response;
  try {
    response = await fetch(url, { headers });
  } catch {
    throw Object.assign(new Error(`${label}: could not connect to Appwrite.`), { statusCode: 503 });
  }
  if (!response.ok) {
    const message = await appwriteMessage(response);
    throw Object.assign(
      new Error(`${label}: Appwrite returned HTTP ${response.status}${message ? `: ${message}` : ''}. Check the table name, database ID, and indexes for the queried attributes.`),
      { statusCode: 503 }
    );
  }
  try {
    const result = await response.json();
    if (!Array.isArray(result.rows)) throw new Error('Rows were not returned.');
    return result.rows;
  } catch {
    throw Object.assign(new Error(`${label}: Appwrite returned an invalid rows response.`), { statusCode: 503 });
  }
}

export async function resolveOrganizationProfile({ endpoint, databaseId, headers, email }) {
  console.log("Database ID: "+ databaseId)
  console.log("Endpoint: "+ endpoint)
  const users = await readRows(
    rowsUrl(endpoint, databaseId, 'users', [equalQuery('email', [email.trim().toLowerCase()])]),
    headers,
    'Moxie account lookup failed'
  );
  const user = users[0];
  if (!user) {
    throw Object.assign(new Error('No Moxie user row is linked to this signed-in account. Verify the users.email value.'), { statusCode: 404 });
  }
  if (user.role !== 'org') {
    throw Object.assign(new Error('Only organization accounts can perform this action.'), { statusCode: 403 });
  }
  if (!Number.isSafeInteger(user.userID)) {
    throw Object.assign(new Error('The Moxie organization user row has no valid numeric userID.'), { statusCode: 409 });
  }

  const organizations = await readRows(
    rowsUrl(endpoint, databaseId, 'organizations', [equalQuery('userID', [user.userID])]),
    headers
  );
  const organization = organizations[0];
  if (!organization) {
    throw Object.assign(
      new Error(`No organization profile is linked to Moxie userID ${user.userID}. Check organizations.userID and run the bootstrap Function to repair the profile.`),
      { statusCode: 404 }
    );
  }
  if (!Number.isSafeInteger(organization.orgID)) {
    throw Object.assign(new Error('The organization profile has no valid numeric orgID. Repair its orgID before publishing.'), { statusCode: 409 });
  }
  return { user, organization };
}

export function sendOrganizationError(res, error, fallback) {
  const status = Number.isInteger(error?.statusCode) ? error.statusCode : 503;
  return res.status(status).json({ error: error instanceof Error ? error.message : fallback });
}
