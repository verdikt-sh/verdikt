import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import type { SendRulesTable } from "@repo/db/sqlite/tables/send-rules.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const RULES_JSON = versionedJson(
  z.object({
    rules: z.array(
      z.object({
        kind: z.string(),
        rule: z.enum(["required", "choice", "never"]),
      }),
    ),
    full: z.array(z.string()),
  }),
);

export class SendRulesMapper implements PersistenceMapper<
  SendRulesAggregate,
  SendRulesTable
> {
  public toDomain(row: Selectable<SendRulesTable>): SendRulesAggregate {
    return new SendRulesAggregate({
      id: row.org_id,
      props: { ...RULES_JSON.parse(row.rules_json), revision: row.revision },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(kept: SendRulesAggregate): Insertable<SendRulesTable> {
    return {
      org_id: kept.orgId,
      rules_json: RULES_JSON.stringify({
        rules: kept.rules,
        full: [...kept.full],
      }),
      revision: kept.revision,
      created_at: kept.createdAt,
      updated_at: kept.updatedAt,
    };
  }
}
