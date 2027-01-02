import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxEntry,
  SyncOutboxPageInput,
  SyncSent,
  SyncUploadPageInput,
  SyncUploadScope,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  AutomationMapper,
  type AutomationSaveArgs,
  COPIED_KEYS,
} from "@repo/core/modules/automation/mappers/automation.mapper";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  AUTOMATION_TRIGGERS_FEATURE,
  AUTOMATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import type { ExpressionBuilder, Kysely } from "kysely";

const COPIED_FIELDS = COPIED_KEYS.map((key) => `automation.${key}` as const);

type AutomationTables =
  AutomationDb extends Kysely<infer Tables> ? Tables : never;

function losesNoTrigger(
  where: ExpressionBuilder<AutomationTables, "automation">,
) {
  return where.or([
    where("automation.trigger", "is", null),
    where("automation.deleted_at", "is not", null),
  ]);
}

@Injectable()
export class AutomationOutboxService implements SyncOutbox<AutomationSaveArgs> {
  public readonly name = "automation.save";

  public readonly pageMax = null;
  readonly #mapper = new AutomationMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
  ) {}

  public open(orgId: string): Promise<void> {
    return this.automations.startWaiting(orgId);
  }

  public close(_orgId: string): Promise<void> {
    return Promise.resolve();
  }

  public async waiting(writer: SyncWriter): Promise<number> {
    const { orgId } = writer;
    const isKnown = this.server.releaseOf(orgId) !== null;
    if (isKnown && !this.isTaken(orgId)) {
      return 0;
    }
    const row = await this.entriesOf(writer)
      .$if(isKnown && !this.keepsTriggers(orgId), (query) =>
        query.where(losesNoTrigger),
      )
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async uploadPage({
    after,
    limit,
    again = false,
    ...scope
  }: SyncUploadPageInput): Promise<AutomationSaveArgs[]> {
    if (!again) {
      return [];
    }
    const rows = await this.inScope(scope)
      .select(COPIED_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) => {
          const updatedAt = after?.updatedAt ?? new Date(0);
          return where.or([
            where("automation.updated_at", ">", updatedAt),
            where.and([
              where("automation.updated_at", "=", updatedAt),
              where("automation.id", ">", after?.id ?? ""),
            ]),
          ]);
        }),
      )
      .orderBy("automation.updated_at")
      .orderBy("automation.id")
      .limit(limit)
      .execute();
    const deviceId = await this.deviceId();
    return rows.map((row) => this.#mapper.toArgs(row, deviceId));
  }

  public uploadCount(): Promise<number> {
    return Promise.resolve(0);
  }

  public async outboxPage(
    { ids, ...writer }: SyncOutboxPageInput,
    limit: number,
  ): Promise<SyncOutboxEntry<AutomationSaveArgs>[]> {
    if (!this.isTaken(writer.orgId)) {
      return [];
    }
    const rows = await this.entriesOf(writer)
      .select([...COPIED_FIELDS, "automation_outbox.revision"])
      .$if(!this.keepsTriggers(writer.orgId), (query) =>
        query.where(losesNoTrigger),
      )
      .$if(ids !== undefined, (query) =>
        query.where("automation.id", "in", ids ?? []),
      )
      .orderBy("automation.updated_at")
      .orderBy("automation.id")
      .limit(limit)
      .execute();
    const deviceId = await this.deviceId();
    return rows.map(({ revision, ...row }) => ({
      args: this.#mapper.toArgs(row, deviceId),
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
      .deleteFrom("automation_outbox")
      .where("org_id", "=", writer.orgId)
      .where("automation_id", "in", this.automationsOf(writer))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("automation_id", "=", id),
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
      .deleteFrom("automation_outbox")
      .where("org_id", "=", writer.orgId)
      .where("automation_id", "in", ids)
      .where("automation_id", "in", this.automationsOf(writer))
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
      .insertInto("automation_outbox")
      .columns(["org_id", "automation_id", "revision"])
      .expression(
        this.automationsOf(writer)
          .clearSelect()
          .select((eb) => [
            "automation.org_id",
            "automation.id",
            eb.lit(1).as("revision"),
          ])
          .where("automation.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "automation_id"]).doNothing(),
      )
      .execute();
  }

  private isTaken(orgId: string): boolean {
    return this.server.offers(orgId, AUTOMATIONS_FEATURE);
  }

  private keepsTriggers(orgId: string): boolean {
    return this.server.offers(orgId, AUTOMATION_TRIGGERS_FEATURE);
  }

  private async deviceId(): Promise<string> {
    return (await this.preferences.localIdentity(this.clock.now())).owner;
  }

  private automationsOf({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("automation")
      .select("automation.id")
      .where("automation.org_id", "=", orgId)
      .where("automation.owner", "=", owner);
  }

  private entriesOf({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("automation_outbox")
      .innerJoin(
        "automation",
        "automation.id",
        "automation_outbox.automation_id",
      )
      .where("automation_outbox.org_id", "=", orgId)
      .where("automation.owner", "=", owner);
  }

  private inScope({ since, ...writer }: SyncUploadScope) {
    return this.automationsOf(writer)
      .clearSelect()
      .where("automation.updated_at", ">=", since ?? new Date(0));
  }
}
