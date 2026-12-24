import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/organization-volunteers.js';

function createResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function configureEnvironment() {
  vi.stubEnv('APPWRITE_ENDPOINT', 'https://appwrite.example/v1');
  vi.stubEnv('APPWRITE_PROJECT_ID', 'test-project');
  vi.stubEnv('MOXIE_SERVER_API_KEY', 'test-server-key');
}

describe('organization volunteer names API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns only the names of volunteers joined to the authenticated organization', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-id', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 91, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 52, userID: 91 }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ memberID: 1, userID: 17 }, { memberID: 2, userID: 18 }] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ rows: [{ userID: 17, first_name: 'Sam', last_name: 'Rivera', email: 'private@example.com' }] })
      });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer jwt' } }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      members: [{ id: '1', name: 'Sam Rivera' }, { id: '2', name: 'Volunteer' }]
    });
    expect(JSON.stringify(response.body)).not.toContain('private@example.com');
    expect(JSON.parse(new URL(fetchMock.mock.calls[3][0].toString()).searchParams.get('queries[]'))).toEqual({
      method: 'equal',
      attribute: 'orgID',
      values: [52]
    });
    expect(JSON.parse(new URL(fetchMock.mock.calls[4][0].toString()).searchParams.get('queries[]'))).toEqual({
      method: 'equal',
      attribute: 'userID',
      values: [17, 18]
    });
  });

  it('rejects volunteer accounts', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'volunteer-auth-id', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 17, role: 'volunteer' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer jwt' } }, response);

    expect(response.statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
