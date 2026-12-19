import { account, bootstrapFunctionId, findUserByEmail, functions, ID, type MoxieUser } from './appwrite';

async function getCurrentAuthUser() {
  try {
    return await account.get();
  } catch (error) {
    if (isUnauthorized(error)) return null;
    throw error;
  }
}

function isUnauthorized(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && Number(error.code) === 401;
}

export async function signIn(email: string, password: string): Promise<{ auth: any; user: MoxieUser }> {
  const current = await getCurrentAuthUser();
  if (current) await account.deleteSession({ sessionId: 'current' });
  await account.createEmailPasswordSession({ email: email.trim().toLowerCase(), password });
  try {
    const auth = await account.get();
    const user = await findUserByEmail(auth.email);
    if (!user) throw new Error('No Moxie profile is linked to this account yet. If registration was interrupted, use Sign Up with the same email and password to finish setup.');
    
    return { auth, user };
  } catch (error) {
    try { await account.deleteSession({ sessionId: 'current' }); } catch { /* ignore cleanup */ }
    throw error;
  }
}

export async function signUp(input: { name: string; email: string; password: string; role: 'volunteer' | 'org' }) {
  if (!bootstrapFunctionId || bootstrapFunctionId.includes('YOUR_')) {
    throw new Error('Registration needs the Moxie bootstrap Appwrite Function. See SETUP.md.');
  }
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!name || !email || !input.password) throw new Error('Enter your name, email, and password.');

  const current = await getCurrentAuthUser();
  if (current && current.email.trim().toLowerCase() !== email) {
    throw new Error('A different Appwrite account is already signed in. Log out of that account before creating this one.');
  }

  // Recover accounts created by an earlier attempt that failed during bootstrap.
  if (!current) {
    try {
      await account.create({ userId: ID.unique(), email, password: input.password, name });
    } catch (e: any) {
      const message = String(e?.message || '').toLowerCase();
      const exists = e?.code === 409 || message.includes('already exists') || message.includes('same email');
      if (!exists) throw e;
    }
  }

  if (current) await account.deleteSession({ sessionId: 'current' });
  await account.createEmailPasswordSession({ email, password: input.password });
  try {
    const auth = await account.get();
    const execution = await functions.createExecution({
      functionId: bootstrapFunctionId,
      body: JSON.stringify({ email: auth.email || email, name, role: input.role, authUserId: auth.$id }),
      async: false
    });

    let result: any;
    try {
      result = JSON.parse(execution.responseBody || '{}');
    } catch {
      throw new Error(`Bootstrap returned an unreadable response (HTTP ${execution.responseStatusCode}). Confirm the Appwrite Function is deployed with entrypoint src/main.js.`);
    }
    if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300 || result?.ok !== true) {
      const detail = result?.message || execution.responseBody?.trim();
      if (detail) {
        throw new Error(`Moxie setup failed (HTTP ${execution.responseStatusCode}): ${detail}`);
      }

      throw new Error(
        `Appwrite bootstrap returned HTTP ${execution.responseStatusCode} without a response body ` +
        `(execution ${execution.$id}, status ${execution.status}, deployment ${execution.deploymentId}, ` +
        `duration ${execution.duration}s). Check this execution's Errors and Logs in Appwrite Console. ` +
        `Your Auth account was created; retry Sign Up with the same credentials after fixing the function.`
      );
    }

    const user = await findUserByEmail(email);
    if (!user) throw new Error('Moxie setup ran, but the user row is not visible yet. Your Auth account is preserved; retry Sign Up with the same credentials.');
    return { auth, user };
  } catch (error) {
    // Keep account and session so a retry can complete the same registration.
    throw error;
  }
}

export async function signOut() { await account.deleteSession({ sessionId: 'current' }); }
