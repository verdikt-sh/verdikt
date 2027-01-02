import { Inject, Injectable } from "@nestjs/common";
import {
  SEND_KINDS,
  SEND_RULES,
  type SendRules,
} from "@repo/server-contract/send-rule";
import { sql } from "kysely";

import type {
  ChangedSendRule,
  SendRuleRepositoryPort,
  StoredSendRules,
} from "~/sending/database/send-rule.repository.port";
import {
  SENDING_DB,
  type SendingDb,
  type SendingTransaction,
} from "~/sending/database/sending.tables";

interface RuleRow {
  kind: string;
  rule: string;
}

function toRules(rows: readonly RuleRow[]): SendRules {
  return Object.fromEntries(
    SEND_KINDS.flatMap((kind) => {
      const stored = rows.find((row) => row.kind === kind)?.rule;
      const rule = SEND_RULES.find((known) => known === stored);
      return rule === undefined ? [] : [[kind, rule]];
    }),
  );
}

@Injectable()
export class SendRuleRepository implements SendRuleRepositoryPort {
  public constructor(@Inject(SENDING_DB) private readonly db: SendingDb) {}

  public find(organizationId: string): Promise<StoredSendRules> {
    return this.read(this.db, organizationId);
  }

  public set({
    organizationId,
    kind,
    rule,
    revision,
    memberId,
    at,
  }: ChangedSendRule): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(
        hashtextextended(${`send-rules/${organizationId}`}, 0)
      )`.execute(trx);
      const stored = await this.read(trx, organizationId);
      if (stored.revision !== revision) {
        return false;
      }
      const changed = {
        rule,
        revision: revision + 1,
        updated_at: at,
        updated_by: memberId,
      };
      await trx
        .insertInto("send_rule")
        .values({ org_id: organizationId, kind, ...changed })
        .onConflict((conflict) =>
          conflict.columns(["org_id", "kind"]).doUpdateSet(changed),
        )
        .execute();
      return true;
    });
  }

  private async read(
    db: SendingDb | SendingTransaction,
    organizationId: string,
  ): Promise<StoredSendRules> {
    const rows = await db
      .selectFrom("send_rule")
      .select(["kind", "rule", "revision"])
      .where("org_id", "=", organizationId)
      .execute();
    return {
      rules: toRules(rows),
      revision: Math.max(0, ...rows.map((row) => row.revision)),
    };
  }
}
