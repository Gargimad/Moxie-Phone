
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activationCodeMatches } from '../../server/volunteer-activation.js';

const { sendMoxieEmail } = vi.hoisted(() => ({
  sendMoxieEmail: vi.fn()
}));

vi.mock('../../server/email.js', () => ({
  sendMoxieEmail
}));

import handler from '../../api/volunteer-import.js';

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
  vi.stubEnv('MOXIE_DATABASE_ID', 'moxie');
  vi.stubEnv('MOXIE_SERVER_API_KEY', 'test-server-key');
  vi.stubEnv('MOXIE_APP_URL', 'https://moxie.example');
  vi.stubEnv('SMTP_HOST', 'smtp.gmail.com');
  vi.stubEnv('SMTP_PORT', '465');
  vi.stubEnv('SMTP_USER', 'sender@gmail.com');
  vi.stubEnv('SMTP_PASSWORD', 'test-app-password');
  vi.stubEnv('SMTP_FROM_NAME', 'Moxie');
  vi.stubEnv('MOXIE_ACTIVATION_CODE_EXPIRY_HOURS', '24');
}

function organizationFetchMock({ activationResponse } = {}) {
  return vi.fn()
    // Appwrite authenticated account.
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        $id: 'org-auth',
        email: 'org@example.com'
      })
    })
    // Moxie organization user record.
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        rows: [{
          userID: 73,
          role: 'org'
        }]
      })
    })
    // Organization profile.
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        rows: [{
          orgID: 12,
          userID: 73,
          org_name: 'Moxie Helpers'
        }]
      })
    })
    // Existing account lookup.
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        rows: []
      })
    })
    // Activation row creation.
    .mockResolvedValueOnce(
      activationResponse || {
        ok: true,
        json: async () => ({
          $id: 'activation-row',
          $permissions: []
        })
      }
    );
}

describe('organization volunteer import API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    sendMoxieEmail.mockReset();
  });

  it('stores only valid activation-table attributes and sends the invitation email', async () => {
    configureEnvironment();

    sendMoxieEmail.mockResolvedValue({
      messageId: 'smtp-message-id',
      accepted: ['jamie@example.org']
    });

    const fetchMock = organizationFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer org-jwt'
      },
      body: {
        volunteers: [{
          row: 2,
          name: 'Jamie Rivera',
          email: 'JAMIE@example.org'
        }]
      }
    }, response);

    expect(response.statusCode).toBe(200);

    expect(response.body).toEqual({
      sentCount: 1,
      failed: [],
      expiryHours: 24
    });

    const stored = JSON.parse(fetchMock.mock.calls[4][1].body);

    // These are the only attributes supported by the activation table.
    expect(stored.data).toMatchObject({
      email: 'jamie@example.org',
      orgID: 12,
      attempts: 0
    });

    expect(Object.keys(stored.data).sort()).toEqual([
      'attempts',
      'code_hash',
      'email',
      'expires_at',
      'orgID'
    ]);

    expect(stored.data.code_hash).toMatch(/^[a-f0-9]{64}$/);

    const expiryMs =
      Date.parse(stored.data.expires_at) - Date.now();

    expect(expiryMs).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(expiryMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

    expect(sendMoxieEmail).toHaveBeenCalledTimes(1);

    const email = sendMoxieEmail.mock.calls[0][0];

    expect(email.to).toBe('jamie@example.org');
    expect(email.subject).toContain('Activate your Moxie');
    expect(email.text).toContain('Hi Jamie Rivera');
    expect(email.text).toContain('Moxie Helpers');

    const code = email.text.match(
      /8-digit activation code: (\d{8})/
    )?.[1];

    expect(code).toBeTruthy();

    expect(
      activationCodeMatches(
        'jamie@example.org',
        code,
        stored.data.code_hash
      )
    ).toBe(true);

    expect(email.text).toContain('expires 24 hours');
    expect(email.text).not.toContain(stored.data.code_hash);
  });

  it('does not store name or organization name in the activation record', async () => {
    configureEnvironment();

    sendMoxieEmail.mockResolvedValue({
      messageId: 'smtp-message-id'
    });

    const fetchMock = organizationFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer org-jwt'
      },
      body: {
        volunteers: [{
          name: 'Jamie Rivera',
          email: 'jamie@example.org'
        }]
      }
    }, response);

    const stored = JSON.parse(fetchMock.mock.calls[4][1].body);

    expect(stored.data).not.toHaveProperty('name');
    expect(stored.data).not.toHaveProperty('org_name');
    expect(stored.data).not.toHaveProperty('userID');
    expect(stored.data).not.toHaveProperty('used_at');
  });

  it('invalidates the activation code when SMTP delivery fails', async () => {
    configureEnvironment();

    sendMoxieEmail.mockRejectedValue(
      new Error('SMTP unavailable')
    );

    const fetchMock = organizationFetchMock();

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({})
    });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer org-jwt'
      },
      body: {
        volunteers: [{
          row: 2,
          name: 'Jamie Rivera',
          email: 'jamie@example.org'
        }]
      }
    }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body.sentCount).toBe(0);
    expect(response.body.failed).toHaveLength(1);

    expect(response.body.failed[0].error).toContain('Gmail SMTP');

    expect(fetchMock.mock.calls[5][0]).toContain(
      '/rows/activation-row'
    );

    const invalidation = JSON.parse(
      fetchMock.mock.calls[5][1].body
    );

    expect(invalidation.data.expires_at).toBeTruthy();
    expect(Date.parse(invalidation.data.expires_at)).toBeGreaterThan(0);
  });

  it('rejects a volunteer account before attempting an import', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'volunteer-auth',
          email: 'volunteer@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            userID: 17,
            role: 'volunteer'
          }]
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer volunteer-jwt'
      },
      body: {
        volunteers: [{
          name: 'Someone',
          email: 'someone@example.org'
        }]
      }
    }, response);

    expect(response.statusCode).toBe(403);
    expect(response.body.error).toContain(
      'Only organization accounts'
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sendMoxieEmail).not.toHaveBeenCalled();
  });

  it('enforces the server-side batch limit', async () => {
    configureEnvironment();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          $id: 'org-auth',
          email: 'org@example.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            userID: 73,
            role: 'org'
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          rows: [{
            orgID: 12,
            userID: 73
          }]
        })
      });

    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {
        authorization: 'Bearer org-jwt'
      },
      body: {
        volunteers: Array.from(
          { length: 251 },
          (_, index) => ({
            email: `person${index}@example.org`,
            name: 'Person'
          })
        )
      }
    }, response);

    expect(response.statusCode).toBe(413);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sendMoxieEmail).not.toHaveBeenCalled();
  });

  it('rejects requests without an authorization token', async () => {
    configureEnvironment();

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();

    await handler({
      method: 'POST',
      headers: {},
      body: {
        volunteers: [{
          name: 'Jamie Rivera',
          email: 'jamie@example.org'
        }]
      }
    }, response);

    expect(response.statusCode).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
