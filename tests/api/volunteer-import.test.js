import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/volunteer-import.js';
import { activationCodeMatches } from '../../server/volunteer-activation.js';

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
  vi.stubEnv('MOXIE_APP_URL', 'https://moxie.example');
  vi.stubEnv('RESEND_API_KEY', 'test-email-key');
  vi.stubEnv('MOXIE_INVITE_FROM', 'Moxie <invites@moxie.example>');
}

describe('organization volunteer import API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('stores only an activation-code hash and sends an invitation to the uploaded email', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 12, userID: 73, org_name: 'Moxie Helpers' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'activation-row' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'email-id' }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer org-jwt' },
      body: { volunteers: [{ row: 2, name: 'Jamie Rivera', email: 'JAMIE@example.org' }] }
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ sentCount: 1, failed: [] });
    const stored = JSON.parse(fetchMock.mock.calls[4][1].body);
    expect(stored.data).toMatchObject({
      email: 'jamie@example.org',
      name: 'Jamie Rivera',
      orgID: 12,
      org_name: 'Moxie Helpers'
    });
    expect(Object.keys(stored.data).sort()).toEqual([
      'code_hash', 'email', 'expires_at', 'name', 'orgID', 'org_name'
    ]);
    expect(stored.data.code_hash).toMatch(/^[a-f0-9]{64}$/);
    const [email] = JSON.parse(fetchMock.mock.calls[5][1].body);
    expect(email.to).toEqual(['jamie@example.org']);
    const code = email.text.match(/code: ([A-F0-9]{12})/)?.[1];
    expect(code).toBeTruthy();
    expect(activationCodeMatches('jamie@example.org', code, stored.data.code_hash)).toBe(true);
    expect(email.text).not.toContain(stored.data.code_hash);
  });

  it('rejects a volunteer account before attempting an import', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'volunteer-auth', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 17, role: 'volunteer' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer volunteer-jwt' },
      body: { volunteers: [{ name: 'Someone', email: 'someone@example.org' }] }
    }, response);

    expect(response.statusCode).toBe(403);
    expect(response.body.error).toContain('Only organization accounts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('enforces the server-side batch limit', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 12, userID: 73 }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer org-jwt' },
      body: { volunteers: Array.from({ length: 251 }, (_, index) => ({ email: `person${index}@example.org`, name: 'Person' })) }
    }, response);

    expect(response.statusCode).toBe(413);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
