import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PushBatch,
  SyncMutation,
  SyncMutationName,
  SyncTable,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type { SyncNumberedWrite } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  type AnsweredPush,
  pairedAnswers,
  type Pushed,
  type PushInput,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { PULL_PAGE_SIZE } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";

function numberedWrite({ id, name, args }: SyncMutation): SyncNumberedWrite {
  const write = createHash("sha256")
    .update(JSON.stringify([name, args]))
    .digest("base64url");
  return { id, write };
}

const TABLES: Record<SyncMutationName, SyncTable> = {
  "task.save": "task",
  "commentThread.save": "comment_thread",
  "commentThread.resolve": "comment_thread",
  "comment.save": "comment",
  "document.save": "document",
  "taskActivity.save": "task_activity",
  "automation.save": "automation_copy",
  "task.label": "task",
  "labelName.save": "label_name",
};

function seenBefore({ mutations }: PushBatch, pushed: Pushed): number {
  const last = mutations.at(-1)?.id ?? 0;
  return pushed.lastMutationId > last
    ? mutations.length
    : pushed.outcomes.lastIndexOf("already-applied") + 1;
}

@Injectable()
export class SyncPushService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly runners: SyncRunnersService,
    private readonly refusals: SyncRefusalService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async push(
    organisation: SyncOrganisationAggregate,
    { name, rows, realigned = false }: PushInput,
  ): Promise<Pushed | null> {
    const mutations: SyncMutation[] = rows.map((args, index) => ({
      id: organisation.lastMutationId + 1 + index,
      name,
      args,
    }));
    const batch = { clientId: organisation.clientId, mutations };
    const writes = mutations.map(numberedWrite);
    const firstGiven = writes.map((write) => organisation.doubts(write));
    if (organisation.sending(writes)) {
      await this.organisations.save(organisation);
    }
    const answer = await this.sync.push({
      identity: { orgId: organisation.orgId, owner: organisation.owner },
      batch,
    });
    if (answer.ok) {
      const { value } = answer;
      const paired = pairedAnswers({ mutations, value });
      if (!paired.ok) {
        this.logger.warn(
          "the server did not answer every change, so the sync engine waits for the next trigger",
          { mutation: paired.unanswered },
        );
        return null;
      }
      const { answered } = paired;
      const pushed: Pushed = {
        lastMutationId: value.lastMutationId,
        outcomes: answered.map(({ outcome }) => outcome),
        applied: value.results.some(({ outcome }) => outcome === "applied"),
        reached: value.reached,
      };
      return this.pushDoubted(organisation, {
        batch,
        rows,
        answered,
        pushed,
        firstGiven,
        realigned,
      });
    }
    if (answer.failure === "out-of-order" && !realigned) {
      organisation.realign(answer.lastMutationId);
      await this.organisations.save(organisation);
      return this.push(organisation, { name, rows, realigned: true });
    }
    if (answer.failure === "busy") {
      this.runners.refused(organisation.orgId, answer.retryAfterMs);
    }
    this.logger.info("the sync engine waits for the next trigger", {
      failure: answer.failure,
    });
    return null;
  }

  private async pushDoubted(
    organisation: SyncOrganisationAggregate,
    { batch, rows, answered, pushed, firstGiven, realigned }: AnsweredPush,
  ): Promise<Pushed | null> {
    const seen = seenBefore(batch, pushed);
    const carriedAnother = batch.mutations.map(
      (mutation, index) =>
        pushed.outcomes[index] !== "applied" &&
        organisation.doubts(numberedWrite(mutation)),
    );
    const unproven = rows.filter(
      (_row, index) =>
        pushed.outcomes[index] === "already-applied" &&
        carriedAnother[index] !== true,
    );
    const name = batch.mutations[0]?.name;
    const held =
      name === undefined || unproven.length === 0
        ? new Set<string>()
        : await this.heldByServer(organisation, { name, rows: unproven });
    if (held === null) {
      return null;
    }
    const reused = rows.map(({ id }, index) => {
      if (carriedAnother[index] === true) return false;
      return pushed.outcomes[index] === "refused"
        ? index < seen && firstGiven[index] === true
        : pushed.outcomes[index] === "already-applied" && !held.has(id);
    });
    const doubted = rows.map(
      (_row, index) => carriedAnother[index] === true || reused[index] === true,
    );
    this.refusals.answered(
      organisation.orgId,
      answered.filter((_mutation, index) => doubted[index] !== true),
    );
    organisation.realign(pushed.lastMutationId);
    if (name === undefined || !doubted.includes(true)) {
      return pushed;
    }
    await this.organisations.save(organisation);
    if (realigned && reused.includes(true)) {
      this.logger.warn(
        "the server had already seen the number of a new change twice in a row, so the sync engine waits for the next trigger",
      );
      return null;
    }
    const again = await this.push(organisation, {
      name,
      rows: rows.filter((_row, index) => doubted[index] === true),
      realigned: true,
    });
    if (again === null) {
      return null;
    }
    const outcomes = [...again.outcomes];
    return {
      ...again,
      outcomes: pushed.outcomes.map((outcome, index) =>
        doubted[index] === true ? (outcomes.shift() ?? outcome) : outcome,
      ),
      applied: pushed.applied || again.applied,
    };
  }

  private async heldByServer(
    organisation: SyncOrganisationAggregate,
    { name, rows }: Pick<PushInput, "name" | "rows">,
  ): Promise<ReadonlySet<string> | null> {
    const held = new Set<string>();
    const writtenAt = new Map(
      rows.map(({ id, updatedAt }) => [id, Date.parse(updatedAt)]),
    );
    let after = organisation.cursor;
    let more = true;
    while (more && held.size < writtenAt.size) {
      if (this.runners.isClosed) return null;
      const answer = await this.sync.pull({
        identity: { orgId: organisation.orgId, owner: organisation.owner },
        window: { after, limit: PULL_PAGE_SIZE },
      });
      if (!answer.ok) {
        if (answer.failure === "busy") {
          this.runners.refused(organisation.orgId, answer.retryAfterMs);
        }
        this.logger.info("the sync engine waits for the next trigger", {
          failure: answer.failure,
        });
        return null;
      }
      for (const { table, row } of answer.value.changes) {
        const at = writtenAt.get(String(row.id));
        if (
          table === TABLES[name] &&
          at !== undefined &&
          Date.parse(String(row.updatedAt)) >= at
        ) {
          held.add(String(row.id));
        }
      }
      after = answer.value.cursor;
      more = answer.value.more;
    }
    return held;
  }
}
