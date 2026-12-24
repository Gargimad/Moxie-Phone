import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/organization-signups.js';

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

describe('organization signup API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns only signup summaries for the authenticated organization opportunities', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-org', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 12, userID: 73 }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ opportunityID: 24 }] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [
            { signupID: 91, opportunityID: 24, userID: 999, group_size: 4, group_name: 'Northside Club', group_notes: 'Step-free access.', hours_logged: 2.5, signup_time: '2025-01-02', status: 'registered' },
            { signupID: 92, opportunityID: 25, userID: 998, group_size: 8, group_name: 'Other group' }
          ]
        })
      });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer jwt' } }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body.signups).toEqual([{
      signupID: 91,
      opportunityID: 24,
      group_size: 4,
      group_name: 'Northside Club',
      group_notes: 'Step-free access.',
      hours_logged: 2.5,
      signup_time: '2025-01-02',
      status: 'registered'
    }]);
    expect(JSON.stringify(response.body)).not.toContain('userID');
    expect(JSON.parse(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('queries[]'))).toEqual({
      method: 'equal',
      attribute: 'email',
      values: ['org@example.com']
    });
    expect(JSON.parse(new URL(String(fetchMock.mock.calls[3][0])).searchParams.get('queries[]'))).toEqual({
      method: 'equal',
      attribute: 'orgID',
      values: [12]
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('rejects volunteer accounts before looking up an organization profile', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-volunteer', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'volunteer' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer jwt' } }, response);

    expect(response.statusCode).toBe(403);
    expect(response.body.error).toContain('Only organization accounts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
