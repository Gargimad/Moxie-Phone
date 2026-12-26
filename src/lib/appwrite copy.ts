import { Account, Client, Functions, ID, Permission, Query, Role, TablesDB } from 'appwrite';

const endpoint = import.meta.env.VITE_APPWRITE_ENDPOINT as string | undefined;
const projectId = import.meta.env.VITE_APPWRITE_PROJECT_ID as string | undefined;
export const databaseId = (import.meta.env.VITE_APPWRITE_DATABASE_ID as string | undefined) || 'moxie';
export const bootstrapFunctionId = import.meta.env.VITE_APPWRITE_BOOTSTRAP_FUNCTION_ID as string | undefined;

export const configReady = Boolean(endpoint && projectId && !projectId.includes('YOUR_'));
export const client = new Client();
if (configReady) client.setEndpoint(endpoint!).setProject(projectId!);
export const account = new Account(client);
export const tables = new TablesDB(client);
export const functions = new Functions(client);
export { ID, Query };

export const TABLE = {
  users: 'users', volunteerProfiles: 'volunteer_profiles', organizations: 'organizations',
  orgMembers: 'org_members', opportunities: 'opportunities', eventSignups: 'event_signups',
  notifications: 'notifications', invitations: 'opportunity_invitations', bookmarks: 'bookmarks',
  careerClusters: 'career_clusters', opportunityClusters: 'opportunity_clusters',
  organizationClusters: 'organization_clusters', volunteerMatch: 'volunteer_match',
  orgNotes: 'org_volunteer_notes', orgFlags: 'org_volunteer_flags', announcements: 'announcements',
  userOrgColors: 'user_org_colors', activationCodes: 'volunteer_activation_codes',
  communityQuestions: 'community_questions', communityAnswers: 'community_answers'
} as const;

export type MoxieUser = {
  $id: string; userID: number; email: string; role: 'volunteer' | 'org';
  email_verified?: number; mfa_enabled?: number; [key: string]: unknown;
};
export type Row = { $id: string; [key: string]: any };

function isPermissionDenied(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error &&
    [401, 403].includes(Number(error.code));
}

export async function listRows(tableId: string, queries: string[] = [], limit = 100): Promise<Row[]> {
  try {
    const response = await tables.listRows({ databaseId, tableId, queries: [...queries, Query.limit(limit)] });
    return (response.rows || []) as Row[];
  } catch (error) {
    if (isPermissionDenied(error)) {
      throw new Error(
        `Appwrite denied read access to the "${tableId}" table. Check its table permissions and row security. ` +
        `For sign-in, your account must be allowed to read its own row in the "users" table; existing migrated rows may need their own read permission.`
      );
    }
    throw error;
  }
}
export async function findUserByEmail(email: string): Promise<MoxieUser | null> {
  console.log("Email: " + email);
  const rows = await listRows(TABLE.users, [Query.equal('email', [email.trim().toLowerCase()])], 2);
  console.log("Rows: " + rows);
  return (rows[0] as MoxieUser) || null;
}
export async function getProfile(user: MoxieUser): Promise<Row | null> {
  const table = user.role === 'volunteer' ? TABLE.volunteerProfiles : TABLE.organizations;
  const key = 'userID';
  const rows = await listRows(table, [Query.equal(key, [user.userID])], 5);
  return rows[0] || null;
}
export async function getMyNotifications(userId: number): Promise<Row[]> {
  return listRows(TABLE.notifications, [Query.equal('userID', [userId]), Query.orderDesc('created_at')], 100);
}
export async function getOpportunities(limit = 60): Promise<Row[]> {
  return listRows(TABLE.opportunities, [Query.orderDesc('created_at')], limit);
}
export async function getMySignups(userId: number): Promise<Row[]> {
  return listRows(TABLE.eventSignups, [Query.equal('userID', [userId]), Query.orderDesc('signup_time')], 100);
}
export async function getMyBookmarks(userId: number): Promise<Row[]> {
  return listRows(TABLE.bookmarks, [Query.equal('userID', [userId])], 200);
}

export async function currentUserPermissions() {
  const authUser = await account.get();
  return [Permission.read(Role.user(authUser.$id)), Permission.update(Role.user(authUser.$id)), Permission.delete(Role.user(authUser.$id))];
}
