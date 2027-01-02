import {
  account, bootstrapFunctionId, findUserByEmail, functions, getProfile, ID,
  type MoxieUser, type Row
} from './appwrite';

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

async function bootstrapProfile(input: {
  email: string;
  name: string;
  role: 'volunteer' | 'org';
  authUserId: string;
}): Promise<MoxieUser> {
  if (!bootstrapFunctionId || bootstrapFunctionId.includes('YOUR_')) {
    throw new Error('Moxie profile setup needs the Appwrite bootstrap Function. See SETUP.md.');
  }

  const execution = await functions.createExecution({
    functionId: bootstrapFunctionId,
    body: JSON.stringify(input),
    async: false
  });

  let result: any;

  try {
    result = JSON.parse(execution.responseBody || '{}');
  } catch {
    throw new Error(`Bootstrap returned an unreadable response (HTTP ${execution.responseStatusCode}). Check the Appwrite Function deployment.`);
  }

  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300 || result?.ok !== true) {
    const detail = result?.message || execution.responseBody?.trim();

    if (detail) {
      throw new Error(`Moxie setup failed (HTTP ${execution.responseStatusCode}): ${detail}`);
    }

    throw new Error(
      `Appwrite bootstrap returned HTTP ${execution.responseStatusCode} without a response body ` +
      `(execution ${execution.$id}, status ${execution.status}, deployment ${execution.deploymentId}).`
    );
  }

  const user = await findUserByEmail(input.email);

  if (!user) {
    throw new Error('Moxie setup ran, but the user row is not visible yet. Retry after checking Appwrite row permissions.');
  }

  return user;
}

export async function ensureOrganizationProfile(name: string): Promise<Row> {
  const normalizedName = name.trim();

  if (!normalizedName) {
    throw new Error('Enter your organization name to create its profile.');
  }

  const auth = await account.get();

  const user = await bootstrapProfile({
    email: auth.email,
    name: normalizedName,
    role: 'org',
    authUserId: auth.$id
  });

  if (user.role !== 'org') {
    throw new Error('This Moxie account is not registered as an organization.');
  }

  const profile = await getProfile(user);

  if (!profile) {
    throw new Error('The organization profile was not created. Check the Appwrite Function execution logs.');
  }

  return profile;
}

export async function signIn(email: string, password: string): Promise<{ auth: any; user: MoxieUser }> {
  const current = await getCurrentAuthUser();

  if (current) {
    await account.deleteSession({ sessionId: 'current' });
  }

  await account.createEmailPasswordSession({
    email: email.trim().toLowerCase(),
    password
  });

  try {
    const auth = await account.get();
    const user = await findUserByEmail(auth.email);

    if (!user) {
      throw new Error('No Moxie profile is linked to this account yet. If registration was interrupted, use Sign Up with the same email and password to finish setup.');
    }

    return { auth, user };
  } catch (error) {
    try {
      await account.deleteSession({ sessionId: 'current' });
    } catch {
      /* ignore cleanup */
    }

    throw error;
  }
}

export async function signUp(input: {
  name: string;
  email: string;
  password: string;
  role: 'volunteer' | 'org';
}) {
  if (!bootstrapFunctionId || bootstrapFunctionId.includes('YOUR_')) {
    throw new Error('Registration needs the Moxie bootstrap Appwrite Function. See SETUP.md.');
  }

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!name || !email || !password) {
    throw new Error('Enter your name, email, and password.');
  }

  if (password.length < 8) {
    throw new Error('Your password must be at least 8 characters.');
  }

  const current = await getCurrentAuthUser();

  if (current && current.email.trim().toLowerCase() !== email) {
    throw new Error('A different Appwrite account is already signed in. Log out of that account before creating this one.');
  }

  // Recover accounts created by an earlier attempt that failed during bootstrap.
  if (!current) {
    try {
      await account.create({
        userId: ID.unique(),
        email,
        password,
        name
      });
    } catch (error: any) {
      const message = String(error?.message || '').toLowerCase();
      const exists =
        error?.code === 409 ||
        message.includes('already exists') ||
        message.includes('same email');

      if (!exists) {
        throw error;
      }
    }
  }

  if (current) {
    await account.deleteSession({ sessionId: 'current' });
  }

  await account.createEmailPasswordSession({ email, password });

  try {
    const auth = await account.get();

    const user = await bootstrapProfile({
      email: auth.email || email,
      name,
      role: input.role,
      authUserId: auth.$id
    });

    return { auth, user };
  } catch (error) {
    // Keep account and session so a retry can complete the same registration.
    throw error;
  }
}

export async function signOut() {
  await account.deleteSession({ sessionId: 'current' });
}

//These 2 are the primary documents that the tf-idf algorithm uses
const PROFILE_FIELDS = ['interests', 'interest', 'skills', 'bio', 'career_cluster', 'career_clusters',
  'career_interest', 'preferred_categories', 'availability', 'description', 'org_name', 'mission'];
const OPPORTUNITY_FIELDS = ['title', 'description', 'category', 'city', 'state', 'location'];