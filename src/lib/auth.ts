import { account, bootstrapFunctionId, findUserByEmail, functions, ID, type MoxieUser } from './appwrite';

export async function signIn(email: string, password: string): Promise<{ auth: any; user: MoxieUser }> {
  await account.createEmailPasswordSession({ email: email.trim().toLowerCase(), password });
  try {
    const auth = await account.get();
    const user = await findUserByEmail(auth.email);
    if (!user) {
      await account.deleteSession({ sessionId: 'current' });
      throw new Error('Your Appwrite account is signed in, but no matching Moxie user record was found. If this is a new account, finish registration first.');
    }
    return { auth, user };
  } catch (error) {
    try { await account.deleteSession({ sessionId: 'current' }); } catch { /* ignore cleanup */ }
    throw error;
  }
}

export async function signUp(input: { name: string; email: string; password: string; role: 'volunteer' | 'org' }) {
  if (!bootstrapFunctionId || bootstrapFunctionId.includes('YOUR_')) {
    throw new Error('Registration needs the Moxie bootstrap Appwrite Function. Sign-in for already-migrated accounts can work without it. See SETUP.md.');
  }
  const email = input.email.trim().toLowerCase();
  await account.create({ userId: ID.unique(), email, password: input.password, name: input.name.trim() });
  await account.createEmailPasswordSession({ email, password: input.password });
  try {
    const auth = await account.get();
    const execution = await functions.createExecution({
      functionId: bootstrapFunctionId,
      body: JSON.stringify({ email, name: input.name.trim(), role: input.role, authUserId: auth.$id }),
      async: false
    });
    let executionResult: any = null;
    try {
      executionResult = JSON.parse(execution.responseBody || '{}');
    } catch {
      throw new Error(execution.responseBody || 'The Moxie account setup function returned an invalid response.');
    }
    if (execution.responseStatusCode >= 400 || executionResult?.ok === false) {
      throw new Error(
        `Bootstrap failed.
    Status: ${execution.responseStatusCode}
    Response: ${execution.responseBody || '(empty response)'}
    Message: ${executionResult?.message || '(no message returned)'}`
      );
    }
    const user = await findUserByEmail(email);
    if (!user) throw new Error('Your account was created, but Moxie could not find its profile record yet. Please contact the app administrator before trying to register again.');
    return { auth, user };
  } catch (error) {
    // Do not delete the Auth account here: a failed function can be retried by an administrator.
    throw error;
  }
}
export async function signOut() { await account.deleteSession({ sessionId: 'current' }); }
