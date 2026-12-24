import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/volunteer-activation.js';
import { hashActivationCode } from '../../server/volunteer-activation.js';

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

describe('volunteer activation API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('verifies a valid code and returns only the invitation details', async () => {
    configureEnvironment();
    const code = 'A1B2C3D4E5F6';
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        rows: [{
          $id: 'activation-row',
          email: 'jamie@example.org',
          name: 'Jamie Rivera',
          org_name: 'Moxie Helpers',
          code_hash: hashActivationCode('jamie@example.org', code),
          expires_at: new Date(Date.now() + 60_000).toISOString()
        }]
      })
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST', headers: {},
      body: { action: 'verify', email: 'JAMIE@example.org', code }
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      verified: true,
      email: 'jamie@example.org',
      name: 'Jamie Rivera',
      organizationName: 'Moxie Helpers'
    });
  });

  it('does not verify expired or already-used activation codes', async () => {
    configureEnvironment();
    const code = 'A1B2C3D4E5F6';
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        rows: [{
          email: 'jamie@example.org',
          code_hash: hashActivationCode('jamie@example.org', code),
          expires_at: new Date(Date.now() - 60_000).toISOString()
        }]
      })
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST', headers: {},
      body: { action: 'verify', email: 'jamie@example.org', code }
    }, response);

    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('do not match an active invitation');
  });

  it('requires a signed-in account using the invited email to complete activation', async () => {
    configureEnvironment();
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ $id: 'other-user', email: 'other@example.org' })
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer unrelated-jwt' },
      body: { action: 'complete', email: 'jamie@example.org', code: 'A1B2C3D4E5F6' }
    }, response);

    expect(response.statusCode).toBe(403);
    expect(response.body.error).toContain('email address that received this invitation');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('marks the verified Moxie user and activation code as complete', async () => {
    configureEnvironment();
    const code = 'A1B2C3D4E5F6';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-user', email: 'jamie@example.org' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            $id: 'activation-row',
            email: 'jamie@example.org',
            orgID: 12,
            code_hash: hashActivationCode('jamie@example.org', code),
            expires_at: new Date(Date.now() + 60_000).toISOString()
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ rows: [{ $id: 'moxie-user-row', email: 'jamie@example.org', role: 'volunteer', userID: 73 }] })
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer volunteer-jwt' },
      body: { action: 'complete', email: 'jamie@example.org', code }
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ activated: true });
    const membership = JSON.parse(fetchMock.mock.calls[4][1].body);
    expect(membership.data).toMatchObject({ userID: 73, orgID: 12, member_role: 'member' });
    expect(membership.permissions).toEqual([
      'read("user:auth-user")',
      'update("user:auth-user")',
      'delete("user:auth-user")'
    ]);
    expect(JSON.parse(fetchMock.mock.calls[5][1].body).data).toEqual({ email_verified: 1 });
    expect(JSON.parse(fetchMock.mock.calls[6][1].body).data.used_at).toBeTruthy();
  });
});
