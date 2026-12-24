import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/opportunities.js';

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

describe('organization opportunity API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('does not allow volunteer accounts to create opportunities', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'volunteer', email: 'volunteer@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 8, role: 'volunteer' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({ method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { title: 'Help' } }, response);

    expect(response.statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('creates a public opportunity linked to its organization', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-user', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 45, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 91 }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'new-event', opportunityID: 42, orgID: 91 }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: {
        title: 'Garden day',
        description: 'Help prepare the community garden.',
        category: 'Environment',
        eventDate: '2027-04-10',
        city: 'Atlanta',
        state: 'GA',
        isRemote: false
      }
    }, response);

    expect(response.statusCode).toBe(201);
    expect(response.body.opportunity.$id).toBe('new-event');
    const createRequest = JSON.parse(fetchMock.mock.calls[3][1].body);
    expect(createRequest.data).toMatchObject({
      title: 'Garden day',
      orgID: 91,
      city: 'Atlanta',
      event_date: '2027-04-10',
      is_remote: 0
    });
    expect(createRequest.permissions).toContain('read("users")');
    expect(createRequest.permissions).toContain('update("user:org-auth-user")');
  });

  it('rejects invalid event fields before attempting creation', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-user', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 45, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 91, userID: 45 }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { title: '', description: '', category: '' }
    }, response);

    expect(response.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('returns a clear not-found error when the organization profile is missing', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-user', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 45, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { title: 'Garden', description: 'Planting day', category: 'Environment' }
    }, response);

    expect(response.statusCode).toBe(404);
    expect(response.body.error).toContain('No organization profile is linked');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects impossible event dates', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-user', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 45, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 91, userID: 45 }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { title: 'Garden', description: 'Planting day', category: 'Environment', eventDate: '2027-02-31' }
    }, response);

    expect(response.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('returns Appwrite schema errors when an event cannot be created', async () => {
    configureEnvironment();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ $id: 'org-auth-user', email: 'org@example.com' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ userID: 45, role: 'org' }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rows: [{ orgID: 91 }] }) })
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ message: 'Unknown attribute: event_date' }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer jwt' },
      body: { title: 'Garden', description: 'Planting day', category: 'Environment' }
    }, response);

    expect(response.statusCode).toBe(503);
    expect(response.body.error).toContain('Unknown attribute: event_date');
  });
});
