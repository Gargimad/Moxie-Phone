import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function newActivationCode() {
  return randomBytes(8).toString('hex').slice(0, 12).toUpperCase();
}

export function hashActivationCode(email, code) {
  return createHash('sha256')
    .update(`${String(email).trim().toLowerCase()}:${String(code).trim().toUpperCase()}`)
    .digest('hex');
}

export function activationCodeMatches(email, code, storedHash) {
  if (typeof storedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  const expected = Buffer.from(hashActivationCode(email, code), 'hex');
  const actual = Buffer.from(storedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function tableRowsUrl(endpoint, databaseId, tableId, queries = [], limit = 100) {
  const url = new URL(`${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`);
  for (const query of queries) url.searchParams.append('queries[]', query);
  url.searchParams.append('limit', String(limit));
  return url;
}

async function failureMessage(response) {
  try {
    const body = await response.json();
    return typeof body?.message === 'string' ? body.message.trim().slice(0, 240) : '';
  } catch {
    return '';
  }
}

export async function readActivationRows(endpoint, databaseId, tableId, headers, queries, limit = 100) {
  const response = await fetch(tableRowsUrl(endpoint, databaseId, tableId, queries, limit), { headers });
  if (!response.ok) {
    const detail = await failureMessage(response);
    throw new Error(`Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
  }
  const result = await response.json();
  if (!Array.isArray(result.rows)) throw new Error('Appwrite returned an invalid rows response.');
  return result.rows;
}

export async function createActivationRow(endpoint, databaseId, tableId, headers, data, permissions) {
  const response = await fetch(
    `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ rowId: randomBytes(16).toString('hex'), data, permissions })
    }
  );
  if (!response.ok) {
    const detail = await failureMessage(response);
    throw new Error(`Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
  }
  return response.json();
}

export async function updateActivationRow(endpoint, databaseId, tableId, rowId, headers, data, permissions) {
  const response = await fetch(
    `${endpoint}/tablesdb/${encodeURIComponent(databaseId)}/tables/${encodeURIComponent(tableId)}/rows/${encodeURIComponent(rowId)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ data, permissions })
    }
  );
  if (!response.ok) {
    const detail = await failureMessage(response);
    throw new Error(`Appwrite returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
  }
  return response.json();
}

export function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
