import { createHash } from "node:crypto";

import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import type { LabelName } from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { KnownLabelNameTable } from "@repo/db/sqlite/tables/known-label-name.table";
import { type Label, labelIdentity } from "@repo/sdk/label";
import type { Selectable } from "kysely";

export type LabelNameRow = Selectable<KnownLabelNameTable>;

export interface StoredLabelNames {
  orgId: string;
  names: readonly LabelNameRow[];
}

function sameIdOnEveryDevice(orgId: string, label: Label): string {
  const hex = createHash("sha256")
    .update(`${orgId}\n${labelIdentity(label)}`)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function nameOf(row: LabelNameRow): LabelName {
  return {
    key: row.key,
    value: row.value,
    toKey: row.to_key,
    toValue: row.to_value,
    hiddenBefore: row.hidden_before,
    namedAt: row.updated_at,
    namedBy: row.set_by,
    deleted: row.deleted_at !== null,
  };
}

export class LabelNamesMapper implements PersistenceMapper<
  LabelNamesAggregate,
  StoredLabelNames
> {
  public toDomain({ orgId, names }: StoredLabelNames): LabelNamesAggregate {
    return new LabelNamesAggregate({
      id: orgId,
      props: {
        names: new Map(
          names.map(nameOf).map((name) => [labelIdentity(name), name]),
        ),
        changed: new Set(),
      },
      createdAt: new Date(
        Math.min(...names.map(({ created_at: at }) => at.getTime())),
      ),
      updatedAt: new Date(
        Math.max(...names.map(({ updated_at: at }) => at.getTime())),
      ),
    });
  }

  public toPersistence(names: LabelNamesAggregate): StoredLabelNames {
    const { orgId } = names;
    return {
      orgId,
      names: names.changedNames.map((name) => ({
        id: sameIdOnEveryDevice(orgId, name),
        org_id: orgId,
        key: name.key,
        value: name.value,
        to_key: name.toKey,
        to_value: name.toValue,
        hidden_before: name.hiddenBefore,
        set_by: name.namedBy,
        created_at: name.namedAt,
        updated_at: name.namedAt,
        deleted_at: name.deleted ? name.namedAt : null,
      })),
    };
  }
}
