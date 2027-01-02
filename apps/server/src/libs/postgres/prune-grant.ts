import { sql, type Transaction } from "kysely";

import type { PruneGrant } from "~/storage/domain/row-prune";

export async function isDeletionHeld<Tables>(
  trx: Transaction<Tables>,
  organizationId: string,
): Promise<boolean> {
  const { rows } = await sql<{ held: boolean }>`
    select coalesce(held_until > now(), false) as held from storage_hold
    where org_id = ${organizationId} for share`.execute(trx);
  return rows[0]?.held === true;
}

export async function isPruneGranted<Tables>(
  trx: Transaction<Tables>,
  grant: PruneGrant | null,
): Promise<boolean> {
  if (grant === null) {
    return true;
  }
  const { organizationId, kind, policyRevision, limitRevision } = grant;
  const policy = await sql`
    select 1 from storage_policy
    where org_id = ${organizationId} and kind = ${kind}
      and revision = ${policyRevision}
    for share`.execute(trx);
  if (policy.rows.length === 0) {
    return false;
  }
  if (limitRevision !== null) {
    const limit = await sql`
      select 1 from storage_limit
      where org_id = ${organizationId} and revision = ${limitRevision}
      for share`.execute(trx);
    if (limit.rows.length === 0) {
      return false;
    }
  }
  return !(await isDeletionHeld(trx, organizationId));
}
