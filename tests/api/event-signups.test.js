import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/event-signups.js';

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

describe('group signup API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('creates a validated group signup using the authenticated volunteer identity', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-volunteer', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'volunteer' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ opportunityID: 24 }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'signup-row', signupID: 99 }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: {
        opportunityID: 24,
        groupSize: 4,
        groupName: 'Northside Club',
        groupNotes: 'We need step-free access.',
        userID: 999
      }
    }, response);

    expect(response.statusCode).toBe(201);
    const signupRequest = JSON.parse(fetchMock.mock.calls[4][1].body);
    expect(signupRequest.data).toMatchObject({
      userID: 73,
      opportunityID: 24,
      group_size: 4,
      group_name: 'Northside Club',
      group_notes: 'We need step-free access.'
    });
    expect(signupRequest.permissions).toContain('read("user:auth-volunteer")');
    expect(signupRequest.data.userID).not.toBe(999);
  });

  it('rejects invalid group sizes before looking up an opportunity', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-volunteer', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'volunteer' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { opportunityID: 24, groupSize: 51 }
    }, response);

    expect(response.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('prevents a volunteer from registering twice for the same opportunity', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'auth-volunteer', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 73, role: 'volunteer' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ opportunityID: 24 }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ signupID: 91 }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { opportunityID: 24, groupSize: 3 }
    }, response);

    expect(response.statusCode).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
