
import {
  Account,
  Client,
  Functions,
  ID,
  Permission,
  Query,
  Role,
  TablesDB,
} from 'appwrite';

const endpoint = import.meta.env.VITE_APPWRITE_ENDPOINT as string | undefined;
const projectId = import.meta.env.VITE_APPWRITE_PROJECT_ID as string | undefined;

export const databaseId =
  (import.meta.env.VITE_APPWRITE_DATABASE_ID as string | undefined) || 'moxie';

export const bootstrapFunctionId =
  import.meta.env.VITE_APPWRITE_BOOTSTRAP_FUNCTION_ID as string | undefined;

export const configReady = Boolean(
  endpoint && projectId && !projectId.includes('YOUR_')
);

export const client = new Client();

if (configReady) {
  client.setEndpoint(endpoint!).setProject(projectId!);
}

export const account = new Account(client);
export const tables = new TablesDB(client);
export const functions = new Functions(client);

export { ID, Query };

export const TABLE = {
  users: 'users',
  volunteerProfiles: 'volunteer_profiles',
  organizations: 'organizations',
  orgMembers: 'org_members',
  opportunities: 'opportunities',
  eventSignups: 'event_signups',
  notifications: 'notifications',
  invitations: 'opportunity_invitations',
  bookmarks: 'bookmarks',
  careerClusters: 'career_clusters',
  opportunityClusters: 'opportunity_clusters',
  organizationClusters: 'organization_clusters',
  volunteerMatch: 'volunteer_match',
  orgNotes: 'org_volunteer_notes',
  orgFlags: 'org_volunteer_flags',
  announcements: 'announcements',
  userOrgColors: 'user_org_colors',
  activationCodes: 'volunteer_activation_codes',
  communityQuestions: 'community_questions',
  communityAnswers: 'community_answers',
} as const;

export type MoxieUser = {
  $id: string;
  userID: number;
  email: string;
  role: 'volunteer' | 'org';
  email_verified?: number;
  mfa_enabled?: number;
  [key: string]: unknown;
};

export type Row = {
  $id: string;
  [key: string]: any;
};

/**
 * Returns true when Appwrite rejected a request because of permissions.
 */
function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    [401, 403].includes(Number(error.code))
  );
}

/**
 * Retrieves rows from an Appwrite table.
 */
export async function listRows(
  tableId: string,
  queries: string[] = [],
  limit = 100
): Promise<Row[]> {
  try {
    const response = await tables.listRows({
      databaseId,
      tableId,
      queries: [...queries, Query.limit(limit)],
    });

    return (response.rows || []) as Row[];
  } catch (error) {
    if (isPermissionDenied(error)) {
      throw new Error(
        `Appwrite denied read access to the "${tableId}" table. ` +
          'Check its table permissions and row security. ' +
          'For sign-in, your account must be allowed to read its own row ' +
          'in the "users" table; existing migrated rows may need their own read permission.'
      );
    }

    throw error;
  }
}

/**
 * Finds a Moxie account using its email address.
 */
export async function findUserByEmail(
  email: string
): Promise<MoxieUser | null> {
  const normalizedEmail = email.trim().toLowerCase();

  const rows = await listRows(
    TABLE.users,
    [Query.equal('email', [normalizedEmail])],
    2
  );

  return (rows[0] as MoxieUser) || null;
}

/**
 * Retrieves the volunteer profile or organization profile for a user.
 */
export async function getProfile(
  user: MoxieUser
): Promise<Row | null> {
  const table =
    user.role === 'volunteer'
      ? TABLE.volunteerProfiles
      : TABLE.organizations;

  const rows = await listRows(
    table,
    [Query.equal('userID', [user.userID])],
    5
  );

  return rows[0] || null;
}

/**
 * Retrieves the signed-in user's notifications.
 *
 * Uses the notifications index:
 *   idx_notifications_user_created
 *
 * Index attributes:
 *   userID ASC
 *   created_at DESC
 *
 * The query is scoped to the requested Moxie user ID.
 */
export async function getMyNotifications(
  userId: number
): Promise<Row[]> {
  if (!Number.isFinite(userId)) {
    throw new Error('A valid user ID is required to retrieve notifications.');
  }

  return listRows(
    TABLE.notifications,
    [
      Query.equal('userID', [userId]),
      Query.orderDesc('created_at'),
    ],
    100
  );
}

/**
 * Checks whether a notification has already been marked as read.
 *
 * An empty string or null read_at value is treated as unread.
 */
export function isNotificationRead(notification: Row): boolean {
  return (
    typeof notification.read_at === 'string' &&
    notification.read_at.trim().length > 0
  );
}

/**
 * Marks a notification as read in Appwrite.
 *
 * The caller must only pass a notification belonging to the
 * currently signed-in user. Appwrite permissions must also
 * enforce that authorization.
 *
 * Returns the updated row after Appwrite confirms the update.
 */
export async function markNotificationRead(
  notification: Row
): Promise<Row> {
  if (!notification?.$id) {
    throw new Error('Cannot mark a notification without an Appwrite row ID.');
  }

  if (isNotificationRead(notification)) {
    return notification;
  }

  const readAt = new Date().toISOString();

  try {
    const updated = await tables.updateRow({
      databaseId,
      tableId: TABLE.notifications,
      rowId: notification.$id,
      data: {
        read_at: readAt,
      },
    });

    return {
      ...notification,
      ...(updated as Row),
      read_at: readAt,
    };
  } catch (error) {
    if (isPermissionDenied(error)) {
      throw new Error(
        'Appwrite denied permission to update this notification. ' +
          'Check the notification row permissions and the signed-in user’s access.'
      );
    }

    throw error;
  }
}

/**
 * Retrieves opportunities.
 */
export async function getOpportunities(
  limit = 60
): Promise<Row[]> {
  return listRows(
    TABLE.opportunities,
    [Query.orderDesc('created_at')],
    limit
  );
}

/**
 * Retrieves event signups belonging to a user.
 */
export async function getMySignups(
  userId: number
): Promise<Row[]> {
  return listRows(
    TABLE.eventSignups,
    [
      Query.equal('userID', [userId]),
      Query.orderDesc('signup_time'),
    ],
    100
  );
}

/**
 * Retrieves bookmarks belonging to a user.
 */
export async function getMyBookmarks(
  userId: number
): Promise<Row[]> {
  return listRows(
    TABLE.bookmarks,
    [Query.equal('userID', [userId])],
    200
  );
}

/**
 * Returns the permissions for the currently authenticated
 * Appwrite account.
 */
export async function currentUserPermissions() {
  const authUser = await account.get();

  return [
    Permission.read(Role.user(authUser.$id)),
    Permission.update(Role.user(authUser.$id)),
    Permission.delete(Role.user(authUser.$id)),
  ];
}
