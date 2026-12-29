import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { EnterpriseDirectory } from '../config.ts';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { writeAuditEvent } from './audit.ts';
import { revokeAllUserSessions } from './session.ts';
import { safeEqual } from './tokens.ts';
import { verifiedEmail } from './ssoService.ts';

export function directoryForBearer(entries: EnterpriseDirectory[], header?: string) {
  const token = /^Bearer ([^\s]+)$/i.exec(header ?? '')?.[1];
  const directory = token && entries.find((e) => e.scimToken && safeEqual(e.scimToken, token));
  if (!directory) throw new AppError(401, 'INVALID_TOKEN', 'A valid SCIM bearer token is required.');
  return directory;
}
const missing = () => new AppError(404, 'NOT_FOUND', 'Directory resource not found.');
const invalid = () => new AppError(400, 'INVALID_SCIM', 'Unsupported directory operation.');
const display = z.string().trim().min(1).max(200);
const members = z.array(z.object({ value: z.uuid() })).max(1000);
const patch = z.object({
  Operations: z
    .array(
      z.object({
        op: z
          .string()
          .toLowerCase()
          .pipe(z.enum(['replace', 'add', 'remove'])),
        path: z.string().optional(),
        value: z.unknown().optional(),
      }),
    )
    .min(1)
    .max(100),
});
const userFields = z.object({
  userName: z.email().max(320),
  displayName: display.optional(),
  active: z.boolean().default(true),
});
const groupFields = z.object({ displayName: display, members: members.default([]) });
type Resource = 'Users' | 'Groups';
type Member = { id: string; user_id: string; role: string; status: string; email: string; name: string };
type Group = { id: string; display_name: string; ids: string[] };
const userSelect = `SELECT m.id,m.user_id,m.role,m.status,u.email,u.name FROM memberships m JOIN users u ON u.id=m.user_id
 WHERE m.organisation_id=$1 AND m.scim_managed AND m.status IN ('ACTIVE','SUSPENDED')`;
const groupSelect = `SELECT g.id,g.display_name,ARRAY(SELECT membership_id FROM scim_group_members gm WHERE gm.group_id=g.id ORDER BY membership_id) ids FROM scim_groups g WHERE g.organisation_id=$1`;
function userResource(row: Member) {
  return {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
    id: row.id,
    userName: row.email,
    displayName: row.name,
    active: row.status === 'ACTIVE',
  };
}
function groupResource(row: Group) {
  return {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
    id: row.id,
    displayName: row.display_name,
    members: row.ids.map((value) => ({ value })),
  };
}
async function list(client: PoolClient, org: string, resource: Resource, query: unknown) {
  const { startIndex, count, filter } = parseInput(
    z.object({
      startIndex: z.coerce.number().int().min(1).default(1),
      count: z.coerce.number().int().min(0).max(1000).default(100),
      filter: z.string().max(400).optional(),
    }),
    query,
  );
  const user = resource === 'Users';
  const match = filter?.match(/^(userName|displayName) eq "([^"]+)"$/i);
  if (filter && (!match || match[1]?.toLowerCase() !== (user ? 'username' : 'displayname'))) throw invalid();
  const where =
    (user ? userSelect : groupSelect) + (match ? (user ? ' AND u.email=lower($2)' : ' AND g.display_name=$2') : '');
  const args = match ? [org, match[2]] : [org];
  const total = await client.query('SELECT count(*)::int AS n FROM (' + where + ') items', args);
  const sql = where + ' ORDER BY id LIMIT $' + (args.length + 1) + ' OFFSET $' + (args.length + 2);
  const rows = (await client.query(sql, [...args, count, startIndex - 1])).rows;
  return {
    schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
    totalResults: total.rows[0].n,
    startIndex,
    itemsPerPage: rows.length,
    Resources: user ? rows.map(userResource) : rows.map(groupResource),
  };
}
async function createUser(client: PoolClient, entry: EnterpriseDirectory, body: unknown) {
  const input = parseInput(userFields, body);
  const email = verifiedEmail(entry, input.userName);
  const user = await client.query(
    `INSERT INTO users(email,name,status) VALUES($1,$2,'ACTIVE') ON CONFLICT DO NOTHING RETURNING id`,
    [email, input.displayName ?? email.split('@')[0]],
  );
  // Only an existing JIT identity in this directory may be adopted. Never attach a local account by email.
  const status = input.active ? 'ACTIVE' : 'SUSPENDED';
  const added = user.rowCount
    ? await client.query(
        `INSERT INTO memberships(organisation_id,user_id,status,role,scim_managed)
 VALUES($1,$2,$3,'OPERATOR',true) RETURNING id`,
        [entry.organisationId, user.rows[0].id, status],
      )
    : await client.query(
        `UPDATE memberships m SET scim_managed=true FROM users u WHERE m.user_id=u.id AND m.organisation_id=$1 AND u.email=$2
 AND m.sso_subject IS NOT NULL AND NOT m.scim_managed AND m.status='ACTIVE' AND m.role NOT IN ('OWNER','ADMIN') RETURNING m.id`,
        [entry.organisationId, email],
      );
  if (!added.rowCount) throw new AppError(409, 'DUPLICATE_USER', 'Directory user already exists.');
  return added.rows[0].id as string;
}
function patchUser(row: Member, body: unknown) {
  const changes = { active: row.status === 'ACTIVE', displayName: row.name };
  for (const op of parseInput(patch, body).Operations) {
    if (op.op === 'remove') throw invalid();
    if (!op.path)
      Object.assign(
        changes,
        parseInput(z.object({ active: z.boolean().optional(), displayName: display.optional() }).strict(), op.value),
      );
    else if (op.path.toLowerCase() === 'active') changes.active = parseInput(z.boolean(), op.value);
    else if (op.path.toLowerCase() === 'displayname') changes.displayName = parseInput(display, op.value);
    else throw invalid();
  }
  return changes;
}

async function handleUser(
  client: PoolClient,
  entry: EnterpriseDirectory,
  id: string | undefined,
  method: string,
  body: unknown,
) {
  const org = entry.organisationId;
  const target = id ?? (await createUser(client, entry, body));
  const {
    rows: [row],
  } = await client.query<Member>(userSelect + ' AND m.id=$2 FOR UPDATE OF u,m', [org, target]);
  if (!row) throw missing();
  if (method === 'GET') return userResource(row);
  if (['OWNER', 'ADMIN'].includes(row.role))
    throw new AppError(403, 'PROTECTED_USER', 'Privileged memberships cannot be provisioned.');
  const input =
    method === 'DELETE'
      ? { active: false, displayName: row.name }
      : method === 'PATCH'
        ? patchUser(row, body)
        : parseInput(userFields, body);
  if ('userName' in input && verifiedEmail(entry, input.userName) !== row.email) throw invalid();
  const { active, displayName } = input;
  if (displayName && displayName !== row.name) {
    // Directory managers must not overwrite the profile of a user shared with another organisation.
    const updated = await client.query(
      "UPDATE users SET name=$2 WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM memberships WHERE user_id=$1 AND organisation_id<>$3 AND status='ACTIVE')",
      [row.user_id, displayName, org],
    );
    if (!updated.rowCount) throw invalid();
    row.name = displayName;
  }
  const status = method === 'DELETE' ? 'REMOVED' : active ? 'ACTIVE' : 'SUSPENDED';
  await client.query('UPDATE memberships SET status=$3 WHERE organisation_id=$1 AND id=$2', [org, target, status]);
  if (status === 'REMOVED') {
    // Suspension is reversible. Permanent removal requires fresh company grants on reactivation.
    await client.query(
      "UPDATE company_memberships SET status='REVOKED', revoked_at=coalesce(revoked_at,now()), revoked_by=NULL WHERE organisation_id=$1 AND membership_id=$2 AND status<>'REVOKED'",
      [org, target],
    );
  }
  if (!active) {
    await revokeAllUserSessions(client, row.user_id, 'SCIM_DEPROVISIONED');
    await client.query('DELETE FROM identity_challenges WHERE user_id=$1', [row.user_id]);
    await client.query('DELETE FROM scim_group_members WHERE organisation_id=$1 AND membership_id=$2', [org, target]);
  }
  await writeAuditEvent(client, {
    organisationId: org,
    action: 'scim.user.' + method.toLowerCase(),
    entityType: 'membership',
    entityId: target,
    after: { status },
  });
  return userResource({ ...row, status });
}

function patchGroup(row: Group, body: unknown) {
  const ids = new Set(row.ids);
  let name = row.display_name;
  for (const op of parseInput(patch, body).Operations) {
    const path = op.path?.toLowerCase();
    if (path === 'displayname' && op.op !== 'remove') {
      name = parseInput(display, op.value);
      continue;
    }
    const match = path?.match(/^members\[value eq "([^"]+)"\]$/);
    if (match && op.op === 'remove') {
      ids.delete(parseInput(z.uuid(), match[1]));
      continue;
    }
    if (path !== 'members') throw invalid();
    if (op.op === 'replace' || (op.op === 'remove' && op.value === undefined)) ids.clear();
    if (op.op === 'remove' && op.value === undefined) continue;
    for (const { value } of parseInput(members, op.value)) {
      if (op.op === 'remove') ids.delete(value);
      else ids.add(value);
    }
  }
  return { displayName: name, members: [...ids].map((value) => ({ value })) };
}
async function handleGroup(client: PoolClient, org: string, id: string | undefined, method: string, body: unknown) {
  const existing = id
    ? (await client.query<Group>(groupSelect + ' AND g.id=$2 FOR UPDATE', [org, id])).rows[0]
    : undefined;
  if (id && !existing) throw missing();
  if (method === 'GET' && existing) return groupResource(existing);
  let result;
  if (method === 'DELETE') {
    await client.query('DELETE FROM scim_groups WHERE organisation_id=$1 AND id=$2', [org, id]);
  } else {
    const input = existing && method === 'PATCH' ? patchGroup(existing, body) : parseInput(groupFields, body);
    const saved = id
      ? await client.query('UPDATE scim_groups SET display_name=$3 WHERE organisation_id=$1 AND id=$2 RETURNING id', [
          org,
          id,
          input.displayName,
        ])
      : await client.query('INSERT INTO scim_groups(organisation_id,display_name) VALUES($1,$2) RETURNING id', [
          org,
          input.displayName,
        ]);
    id = saved.rows[0].id as string;
    const ids = [...new Set(input.members.map((member) => member.value))];
    await client.query('DELETE FROM scim_group_members WHERE organisation_id=$1 AND group_id=$2', [org, id]);
    const inserted = await client.query(
      `INSERT INTO scim_group_members(organisation_id,group_id,membership_id)
 SELECT $1,$2,id FROM memberships WHERE organisation_id=$1 AND id=ANY($3::uuid[]) AND scim_managed AND status='ACTIVE'`,
      [org, id, ids],
    );
    if (inserted.rowCount !== ids.length) throw invalid();
    result = groupResource({ id, display_name: input.displayName, ids });
  }
  await writeAuditEvent(client, {
    organisationId: org,
    action: 'scim.group.' + method.toLowerCase(),
    entityType: 'scim_group',
    entityId: id ?? null,
  });
  return result;
}

export async function provision(
  client: PoolClient,
  entry: EnterpriseDirectory,
  resource: Resource,
  method: string,
  id: string | undefined,
  body: unknown,
  query: unknown,
) {
  const org = entry.organisationId;
  if (!(await client.query("SELECT id FROM organisations WHERE id=$1 AND status='ACTIVE'", [org])).rowCount)
    throw missing();
  if (!id && method === 'GET') return list(client, org, resource, query);
  return resource === 'Users'
    ? handleUser(client, entry, id, method, body)
    : handleGroup(client, org, id, method, body);
}
