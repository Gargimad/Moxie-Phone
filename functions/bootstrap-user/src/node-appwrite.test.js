import { describe, expect, it, vi } from 'vitest';
import { Client, TablesDB } from 'node-appwrite';
import { allocateOrgID, ensureOwnerPermissions } from './main.js';

describe('node-appwrite TablesDB integration', () => {
  it('constructs TablesDB with the configured Appwrite client', () => {
    const client = new Client()
      .setEndpoint('https://cloud.appwrite.io/v1')
      .setProject('moxie-test')
      .setKey('test-key');

    const db = new TablesDB(client);

    expect(db).toBeInstanceOf(TablesDB);
    expect(typeof db.listRows).toBe('function');
  });
});

describe('organization ID allocation', () => {
  it('retries when a candidate ID is already in use', async () => {
    const candidates = [123456789, 234567890];
    const db = {
      listRows: vi.fn()
        .mockResolvedValueOnce({ rows: [{ orgID: 123456789 }] })
        .mockResolvedValueOnce({ rows: [] })
    };

    await expect(allocateOrgID(db, () => candidates.shift())).resolves.toBe(234567890);
    expect(db.listRows).toHaveBeenCalledTimes(2);
  });
});

describe('existing Moxie row permissions', () => {
  it('preserves existing permissions while granting the account owner access', async () => {
    const db = { updateRow: vi.fn().mockResolvedValue({}) };

    await ensureOwnerPermissions(db, 'volunteer_profiles', {
      $id: 'profile-row',
      $permissions: ['read("users")']
    }, 'auth-user-id', true);

    const update = db.updateRow.mock.calls[0][0];
    expect(update.tableId).toBe('volunteer_profiles');
    expect(update.data).toEqual({});
    expect(update.permissions).toEqual(expect.arrayContaining([
      'read("users")',
      'read("user:auth-user-id")',
      'update("user:auth-user-id")'
    ]));
  });
});
