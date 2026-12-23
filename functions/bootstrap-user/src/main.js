import { Client, TablesDB, ID, Query, Permission, Role } from 'node-appwrite';
import { randomInt } from 'node:crypto';

const DATABASE_ID = process.env.MOXIE_DATABASE_ID || 'moxie';
const USERS = 'users';
const PROFILES = 'volunteer_profiles';
const ORGS = 'organizations';

async function findOne(db, tableId, field, value) {
  const result = await db.listRows({
    databaseId: DATABASE_ID,
    tableId,
    queries: [Query.equal(field, [value]), Query.limit(1)]
  });
  return result.rows?.[0] || null;
}

export async function ensureOwnerPermissions(db, tableId, row, callerId, canUpdate) {
  const permissions = new Set(Array.isArray(row.$permissions) ? row.$permissions : []);
  permissions.add(Permission.read(Role.user(callerId)));
  if (canUpdate) permissions.add(Permission.update(Role.user(callerId)));
  if (permissions.size === (row.$permissions || []).length) return;
  await db.updateRow({
    databaseId: DATABASE_ID,
    tableId,
    rowId: row.$id,
    data: {},
    permissions: [...permissions]
  });
}

export async function allocateOrgID(db, nextCandidate = () => randomInt(100000000, 999999999)) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = nextCandidate();
    if (!await findOne(db, ORGS, 'orgID', candidate)) return candidate;
  }
  throw new Error('Could not allocate a unique organization ID after 20 attempts.');
}

export default async ({ req, res, log, error }) => {
  try {
    const body = req.bodyJson || JSON.parse(req.body || '{}');
    const { email, name, role, authUserId } = body;
    const callerId = req.headers['x-appwrite-user-id'];
    if (!callerId || callerId !== authUserId) {
      return res.json({ ok: false, message: 'Authenticated user mismatch. Set the function execute access to Users.' }, 403);
    }
    if (!email || !name || !['volunteer', 'org'].includes(role)) {
      return res.json({ ok: false, message: 'Email, name, and a valid role are required.' }, 400);
    }

    const serverApiKey = process.env.MOXIE_SERVER_API_KEY || process.env.APPWRITE_API_KEY;
    if (!serverApiKey) {
      return res.json({ ok: false, message: 'Missing function secret MOXIE_SERVER_API_KEY.' }, 500);
    }
    if (!process.env.APPWRITE_FUNCTION_API_ENDPOINT || !process.env.APPWRITE_FUNCTION_PROJECT_ID) {
      return res.json({ ok: false, message: 'Appwrite function runtime endpoint/project variables are missing.' }, 500);
    }

    const client = new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT)
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(serverApiKey);
    const db = new TablesDB(client);
    const normalizedEmail = String(email).trim().toLowerCase();

    // Idempotent recovery: an earlier execution may have created the users row
    // and failed before creating the role-specific row. Always repair that row.
    let user = await findOne(db, USERS, 'email', normalizedEmail);
    const userAlreadyExisted = Boolean(user);
    let userID = user?.userID;

    if (!user) {
      let allocated = false;
      for (let attempt = 0; attempt < 20; attempt++) {
        const candidate = randomInt(100000000, 999999999);
        const collision = await findOne(db, USERS, 'userID', candidate);
        if (!collision) {
          userID = candidate;
          allocated = true;
          break;
        }
      }
      if (!allocated) {
        return res.json({ ok: false, message: 'Could not allocate a unique Moxie user ID after 20 attempts.' }, 503);
      }

      user = await db.createRow({
        databaseId: DATABASE_ID,
        tableId: USERS,
        rowId: ID.unique(),
        data: {
          userID,
          email: normalizedEmail,
          //password: 'APPWRITE_AUTH_MANAGED',
          role,
          email_verified: 0,
          mfa_enabled: 0
        },
        permissions: [Permission.read(Role.user(callerId))]
      });
      log(`Created Moxie user row ${userID} for ${normalizedEmail}.`);
    }

    if (user.role !== role) {
      return res.json({ ok: false, message: 'This email is already linked to a Moxie account with a different role. Sign in instead.' }, 409);
    }
    await ensureOwnerPermissions(db, USERS, user, callerId, false);

    const profileTable = role === 'volunteer' ? PROFILES : ORGS;
    const profile = await findOne(db, profileTable, 'userID', userID);
    if (profile) await ensureOwnerPermissions(db, profileTable, profile, callerId, true);
    if (!profile) {
      if (role === 'volunteer') {
        const parts = String(name).trim().split(/\s+/);
        await db.createRow({
          databaseId: DATABASE_ID, tableId: PROFILES, rowId: ID.unique(),
          data: {
            userID,
            first_name: parts[0] || '',
            last_name: parts.slice(1).join(' '),
            state: 'GA',
            preferred_contact: 'email',
            hours_goal: 0,
            has_transportation: 0,
            can_work_remote: 0
          },
          permissions: [Permission.read(Role.user(callerId)), Permission.update(Role.user(callerId))]
        });
      } else {
        const orgID = await allocateOrgID(db);
        await db.createRow({
          databaseId: DATABASE_ID, tableId: ORGS, rowId: ID.unique(),
          data: { orgID, userID, org_name: String(name).trim(), description: '', accepting_volunteers: 1, remote_friendly: 0 },
          permissions: [Permission.read(Role.user(callerId)), Permission.update(Role.user(callerId))]
        });
      }
      log(`Created missing ${role} profile for Moxie user ${userID}.`);
    }

    return res.json({ ok: true, userID, role, repaired: userAlreadyExisted && !profile });
  } catch (e) {
    error(e?.stack || String(e));
    const detail = String(e?.message || e || 'Unknown function error');
    return res.json({ ok: false, message: `Moxie profile creation failed: ${detail}` }, 500);
  }
};
