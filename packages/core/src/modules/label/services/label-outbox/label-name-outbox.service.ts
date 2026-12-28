import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxEntry,
  SyncOutboxPageInput,
  SyncSent,
  SyncUploadPageInput,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import type { LabelNameRow } from "@repo/core/modules/label/mappers/label-names.mapper";
import { ServerService } from "@repo/core/modules/server/server.service";
import { LABELS_FEATURE } from "@repo/server-contract/protocol";
import type { LabelNameSaveArgs } from "@repo/server-contract/sync.contract";

function argsOf(row: LabelNameRow): LabelNameSaveArgs {
  return {
    id: row.id,
    visibility: "organization",
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    key: row.key,
    value: row.value,
    toKey: row.to_key,
    toValue: row.to_value,
    hiddenBefore: row.hidden_before?.toISOString() ?? null,
  };
}

@Injectable()
export class LabelNameOutboxService implements SyncOutbox<LabelNameSaveArgs> {
  public readonly name = "labelName.save";

  public readonly pageMax = null;

  public constructor(
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly server: ServerService,
  ) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("label_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public close(_orgId: string): Promise<void> {
    return Promise.resolve();
  }

  public async waiting(writer: SyncWriter): Promise<number> {
    const { orgId } = writer;
    if (!this.isTaken(orgId) && this.server.releaseOf(orgId) !== null) {
      return 0;
    }
    const row = await this.entriesOf(writer)
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async uploadPage({
    again = false,
    after,
    limit,
    ...writer
  }: SyncUploadPageInput): Promise<LabelNameSaveArgs[]> {
    if (!again) {
      return [];
    }
    const rows = await this.namedBy(writer)
      .selectAll()
      .$if(after !== null, (query) => query.where("id", ">", after?.id ?? ""))
      .orderBy("id")
      .limit(limit)
      .execute();
    return rows.map(argsOf);
  }

  public uploadCount(): Promise<number> {
    return Promise.resolve(0);
  }

  public async outboxPage(
    { ids, ...writer }: SyncOutboxPageInput,
    limit: number,
  ): Promise<SyncOutboxEntry<LabelNameSaveArgs>[]> {
    if (!this.isTaken(writer.orgId)) {
      return [];
    }
    const rows = await this.entriesOf(writer)
      .selectAll("known_label_name")
      .select("known_label_name_outbox.revision")
      .$if(ids !== undefined, (query) =>
        query.where("known_label_name.id", "in", ids ?? []),
      )
      .orderBy("known_label_name.updated_at")
      .orderBy("known_label_name.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: argsOf(row),
      revision,
    }));
  }

  public async acknowledge(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("known_label_name_outbox")
      .where("org_id", "=", writer.orgId)
      .where("name_id", "in", this.namesOf(writer))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("name_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("known_label_name_outbox")
      .where("org_id", "=", writer.orgId)
      .where("name_id", "in", ids)
      .where("name_id", "in", this.namesOf(writer))
      .execute();
  }

  public async requeue(
    writer: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .insertInto("known_label_name_outbox")
      .columns(["org_id", "name_id", "revision"])
      .expression(
        this.namedBy(writer)
          .select((eb) => ["org_id", "id", eb.lit(1).as("revision")])
          .where("id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "name_id"]).doNothing(),
      )
      .execute();
  }

  private isTaken(orgId: string): boolean {
    return this.server.offers(orgId, LABELS_FEATURE);
  }

  private namesOf(writer: SyncWriter) {
    return this.namedBy(writer).select("known_label_name.id");
  }

  private namedBy({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("known_label_name")
      .where("known_label_name.org_id", "=", orgId)
      .where("known_label_name.set_by", "=", owner);
  }

  private entriesOf({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("known_label_name_outbox")
      .innerJoin(
        "known_label_name",
        "known_label_name.id",
        "known_label_name_outbox.name_id",
      )
      .where("known_label_name_outbox.org_id", "=", orgId)
      .where("known_label_name.set_by", "=", owner);
  }
}
