import { Client, TablesDB, ID, Query, Permission, Role } from 'node-appwrite';
import { randomInt } from 'node:crypto';

const DATABASE_ID = process.env.MOXIE_DATABASE_ID || 'moxie';
const USERS = 'users';
const PROFILES = 'volunteer_profiles';
const ORGS = 'organizations';

export default async ({ req, res, log, error }) => {
  try {
    const body = req.bodyJson || JSON.parse(req.body || '{}');
    const { email, name, role, authUserId } = body;
    const callerId = req.headers['x-appwrite-user-id'];
    if (!callerId || callerId !== authUserId) return res.json({ ok: false, message: 'Authenticated user mismatch.' }, 403);
    if (!email || !name || !['volunteer', 'org'].includes(role)) return res.json({ ok: false, message: 'Email, name, and a valid role are required.' }, 400);

    const serverApiKey = process.env.MOXIE_SERVER_API_KEY || process.env.APPWRITE_API_KEY;
    if (!serverApiKey) {
      return res.json({
        ok: false,
        message: 'The bootstrap function is missing MOXIE_SERVER_API_KEY (or APPWRITE_API_KEY).'
      }, 500);
    }

    const client = new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT)
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(serverApiKey);
    const db = new TablesDB(client);
    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await db.listRows({ databaseId: DATABASE_ID, tableId: USERS, queries: [Query.equal('email', [normalizedEmail]), Query.limit(1)] });
    if (existing.rows.length) return res.json({ ok: true, alreadyLinked: true, userID: existing.rows[0].userID });

    // The old Moxie schema uses integer userID foreign keys. Allocate a fresh
    // integer server-side and check uniqueness before creating the row.
    let userID = 0;
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = randomInt(100000000, 999999999);
      const collision = await db.listRows({ databaseId: DATABASE_ID, tableId: USERS, queries: [Query.equal('userID', [candidate]), Query.limit(1)] });
      if (!collision.rows.length) { userID = candidate; break; }
    }
    if (!userID) return res.json({ ok: false, message: 'Could not allocate a Moxie user ID. Please retry.' }, 503);

    await db.createRow({
      databaseId: DATABASE_ID,
      tableId: USERS,
      rowId: ID.unique(),
      data: {
        userID,
        email: normalizedEmail,
        // Authentication is handled by Appwrite Auth. This marker is not a password.
        password: 'APPWRITE_AUTH_MANAGED',
        role,
        email_verified: 0,
        mfa_enabled: 0
      },
      permissions: [Permission.read(Role.user(callerId))]
    });

    if (role === 'volunteer') {
      const parts = String(name).trim().split(/\s+/);
      await db.createRow({
        databaseId: DATABASE_ID, tableId: PROFILES, rowId: ID.unique(),
        data: { userID, first_name: parts[0] || '', last_name: parts.slice(1).join(' '), state: 'GA', preferred_contact: 'email', hours_goal: 0, has_transportation: 0, can_work_remote: 0 },
        permissions: [Permission.read(Role.user(callerId)), Permission.update(Role.user(callerId))]
      });
    } else {
      await db.createRow({
        databaseId: DATABASE_ID, tableId: ORGS, rowId: ID.unique(),
        data: { userID, org_name: String(name).trim(), description: '', accepting_volunteers: 1, remote_friendly: 0 },
        permissions: [Permission.read(Role.user(callerId)), Permission.update(Role.user(callerId))]
      });
    }
    log(`Created Moxie ${role} profile for ${normalizedEmail} (${userID}).`);
    return res.json({ ok: true, userID, role });
  } catch (e) {
    error(e?.stack || String(e));
    const detail = String(e?.message || e || 'Unknown function error');
    return res.json({
      ok: false,
      message: `Moxie profile creation failed: ${detail}`
    }, 500);
  }
};
