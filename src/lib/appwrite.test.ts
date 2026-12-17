import { afterEach, describe, expect, it, vi } from 'vitest';
import { findUserByEmail, tables } from './appwrite';

describe('Moxie user lookup permissions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([401, 403])('explains Appwrite read permission errors (HTTP %i)', async code => {
    vi.spyOn(tables, 'listRows').mockRejectedValue({ code });

    await expect(findUserByEmail('volunteer@example.com')).rejects.toThrow(
      /Appwrite denied read access to the "users" table.*row security.*own row/
    );
  });

  it('preserves non-permission errors', async () => {
    const failure = new Error('Appwrite is unavailable');
    vi.spyOn(tables, 'listRows').mockRejectedValue(failure);

    await expect(findUserByEmail('volunteer@example.com')).rejects.toBe(failure);
  });
});
