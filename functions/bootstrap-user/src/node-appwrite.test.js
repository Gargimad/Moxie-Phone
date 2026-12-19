import { describe, expect, it } from 'vitest';
import { Client, TablesDB } from 'node-appwrite';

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
