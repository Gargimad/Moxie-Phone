
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/announcements.js';

function createResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

function configureEnvironment() {
  vi.stubEnv('APPWRITE_ENDPOINT', 'https://appwrite.example/v1');
  vi.stubEnv('APPWRITE_PROJECT_ID', 'test-project');
  vi.stubEnv('MOXIE_SERVER_API_KEY', 'test-server-key');
}

describe('announcement publishing API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('only allows organization Moxie accounts to publish', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'auth-user',
          email: 'volunteer@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 42, role: 'volunteer' }]
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: 'Update',
        body: 'Our event is coming up.'
      }
    }, response);

    expect(response.statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('publishes an announcement with authenticated read and author-only edit permissions', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'org-auth-user',
          email: 'org@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 42, role: 'org' }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ orgID: 51, userID: 42 }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'announcement-row',
          title: 'Update',
          body: 'Our event is coming up.'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: []
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: ' Update ',
        body: ' Our event is coming up. '
      }
    }, response);

    expect(response.statusCode).toBe(201);
    expect(response.body.announcement.$id).toBe('announcement-row');
    expect(response.body.notificationsSent).toBe(0);

    expect(
      fetchMock.mock.calls[3][1].headers['X-Appwrite-Key']
    ).toBe('test-server-key');

    const createRequest = JSON.parse(
      fetchMock.mock.calls[3][1].body
    );

    expect(createRequest.data).toMatchObject({
      orgID: 51,
      title: 'Update',
      body: 'Our event is coming up.'
    });

    expect(createRequest.permissions).toContain('read("users")');
    expect(createRequest.permissions).toContain(
      'update("user:org-auth-user")'
    );
  });

  it('creates a private notification for each organization member', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'org-auth-user',
          email: 'org@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 42, role: 'org' }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            orgID: 51,
            userID: 42,
            org_name: 'Garden Group'
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'announcement-row',
          title: 'Update',
          body: 'Our event is coming up.'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 17 }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            userID: 17,
            email: 'volunteer@example.com'
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          users: [{
            $id: 'volunteer-auth-user',
            email: 'volunteer@example.com'
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'notification-row'
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: ' Update ',
        body: ' Our event is coming up. '
      }
    }, response);

    expect(response.statusCode).toBe(201);
    expect(response.body.notificationsSent).toBe(1);
    expect(response.body.notificationWarning).toBe('');

    const notificationRequest = JSON.parse(
      fetchMock.mock.calls[7][1].body
    );

    expect(notificationRequest.data).toMatchObject({
      userID: 17,
      message: 'Garden Group posted an announcement: Update',
      type: 'Announcement'
    });

    expect(notificationRequest.data).not.toHaveProperty(
      'related_opportunity_id'
    );

    expect(notificationRequest.permissions).toEqual([
      'read("user:volunteer-auth-user")',
      'update("user:volunteer-auth-user")',
      'delete("user:volunteer-auth-user")'
    ]);
  });

  it('reports when a member has no matching Appwrite Auth account', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'org-auth-user',
          email: 'org@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 42, role: 'org' }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ orgID: 51, userID: 42 }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'announcement-row',
          title: 'Update'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 17 }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            userID: 17,
            email: 'volunteer@example.com'
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          users: []
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: 'Update',
        body: 'Our event is coming up.'
      }
    }, response);

    expect(response.statusCode).toBe(201);
    expect(response.body.notificationsSent).toBe(0);

    expect(response.body.notificationWarning).toContain(
      'No Appwrite Auth account matches'
    );

    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('explains when the organization profile is missing', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'org-auth-user',
          email: 'org@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{ userID: 42, role: 'org' }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: []
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: 'Update',
        body: 'Our event is coming up.'
      }
    }, response);

    expect(response.statusCode).toBe(404);

    expect(response.body.error).toContain(
      'No organization profile is linked'
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid announcement content', async () => {
    configureEnvironment();

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        $id: 'org-auth-user',
        email: 'org@example.com'
      })
    });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer appwrite-user-jwt'
      },
      body: {
        title: ' '.repeat(121),
        body: ''
      }
    }, response);

    expect(response.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
