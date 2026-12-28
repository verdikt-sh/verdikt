import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PushBatch,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type { SyncNumberedWrite } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SYNCED_KINDS } from "@repo/core/modules/sync/domain/synced-kind/synced-kind.catalog";
import { PULL_PAGE_SIZE } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import {
  type AnsweredPush,
  HALF_ANSWERED,
  pairedAnswers,
  type Pushed,
  type PushInput,
  type SendFailure,
  sendFailureOf,
  STOPPED,
  UNSETTLED,
} from "@repo/core/modules/sync/services/sync-push/sync-push.types";
import { SyncRollbackService } from "@repo/core/modules/sync/services/sync-rollback/sync-rollback.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";

function numberedWrite({ id, name, args }: SyncMutation): SyncNumberedWrite {
  const write = createHash("sha256")
    .update(JSON.stringify([name, args]))
    .digest("base64url");
  return { id, write };
}

function seenBefore(
  { mutations }: PushBatch,
  { lastMutationId, answers }: Pushed,
): number {
  const last = mutations.at(-1)?.id ?? 0;
  return lastMutationId > last
    ? mutations.length
    : answers.findLastIndex(({ outcome }) => outcome === "already-applied") + 1;
}

@Injectable()
export class SyncPushService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly rollbacks: SyncRollbackService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async push(
    organisation: SyncOrganisationAggregate,
    input: PushInput,
  ): Promise<Pushed | SendFailure> {
    const { name, rows, signal, realigned = false } = input;
    const mutations: SyncMutation[] = rows.map((args, index) => ({
      id: organisation.lastMutationId + 1 + index,
      name,
      args,
    }));
    const batch = { clientId: organisation.clientId, mutations };
    const writes = mutations.map(numberedWrite);
    const firstGiven = writes.map((write) => organisation.doubts(write));
    const keptProof = organisation.keepProof();
    if (organisation.sending(writes) || keptProof) {
      await this.organisations.save(organisation);
    }
    const answer = await this.sync.push({
      identity: organisation.writer,
      batch,
      signal,
    });
    if (answer.ok) {
      const { lastMutationId, reached } = answer.value;
      const answers = pairedAnswers(mutations, answer.value);
      if (answers === null) {
        this.logger.warn("the server did not answer every change it was sent", {
          sent: mutations.length,
          answered: answer.value.results.length,
        });
        return HALF_ANSWERED;
      }
      return this.pushDoubted(organisation, {
        batch,
        input,
        pushed: {
          ok: true,
          lastMutationId,
          answers,
          reached,
          replayFrom: null,
        },
        firstGiven,
      });
    }
    if (
      answer.failure === "out-of-order" &&
      (await this.rollbacks.foundInPush(
        organisation,
        answer.lastMutationId,
      )) === "resending"
    ) {
      return STOPPED;
    }
    if (answer.failure === "out-of-order" && !realigned) {
      organisation.realign(answer.lastMutationId);
      await this.organisations.save(organisation);
      return this.push(organisation, { ...input, realigned: true });
    }
    const failure = sendFailureOf(answer);
    this.logger.info("a push did not go through", {
      failure: failure.failure,
      sent: mutations.length,
    });
    return failure;
  }

  private async pushDoubted(
    organisation: SyncOrganisationAggregate,
    { batch, input, pushed, firstGiven }: AnsweredPush,
  ): Promise<Pushed | SendFailure> {
    const { rows, realigned = false } = input;
    const outcomes = pushed.answers.map(({ outcome }) => outcome);
    const seen = seenBefore(batch, pushed);
    const carriedAnother = batch.mutations.map(
      (mutation, index) =>
        outcomes[index] !== "applied" &&
        organisation.doubts(numberedWrite(mutation)),
    );
    const unproven = rows.filter(
      (_row, index) =>
        outcomes[index] === "already-applied" && carriedAnother[index] !== true,
    );
    const held =
      unproven.length === 0
        ? new Set<string>()
        : await this.heldByServer(organisation, { ...input, rows: unproven });
    if (!(held instanceof Set)) {
      return held;
    }
    const reused = rows.map(({ id }, index) => {
      if (carriedAnother[index] === true) return false;
      return outcomes[index] === "refused"
        ? index < seen && firstGiven[index] === true
        : outcomes[index] === "already-applied" && !held.has(id);
    });
    const doubted = rows.map(
      (_row, index) => carriedAnother[index] === true || reused[index] === true,
    );
    const replayFrom = held.size > 0 ? organisation.proofStart : null;
    organisation.realign(pushed.lastMutationId);
    if (replayFrom !== null) {
      organisation.rewind(replayFrom);
    }
    await this.organisations.save(organisation);
    if (!doubted.includes(true)) {
      return { ...pushed, replayFrom };
    }
    if (realigned && reused.includes(true)) {
      this.logger.warn(
        "the server had already seen the number of a new change twice in a row, so the sends wait",
      );
      return UNSETTLED;
    }
    const again = await this.push(organisation, {
      ...input,
      rows: rows.filter((_row, index) => doubted[index] === true),
      realigned: true,
    });
    if (!again.ok) {
      return again;
    }
    const answers = [...again.answers];
    return {
      ...again,
      replayFrom: replayFrom ?? again.replayFrom,
      answers: pushed.answers.map((answer, index) =>
        doubted[index] === true ? (answers.shift() ?? answer) : answer,
      ),
    };
  }

  private async heldByServer(
    organisation: SyncOrganisationAggregate,
    { name, rows, signal }: PushInput,
  ): Promise<Set<string> | SendFailure> {
    const held = new Set<string>();
    if (!SYNCED_KINDS[name].dated) {
      return held;
    }
    const writtenAt = new Map(
      rows.map(({ id, updatedAt }) => [id, Date.parse(updatedAt)]),
    );
    let after = organisation.proofStart;
    let more = true;
    while (more && held.size < writtenAt.size) {
      if (signal?.aborted === true) return STOPPED;
      const answer = await this.sync.pull({
        identity: organisation.writer,
        window: { after, limit: PULL_PAGE_SIZE },
        signal,
      });
      if (!answer.ok) {
        const failure = sendFailureOf(answer);
        this.logger.info("a pull that proves a push did not go through", {
          failure: failure.failure,
        });
        return failure.failure === "failed" ? UNSETTLED : failure;
      }
      for (const { table, row } of answer.value.changes) {
        const at = writtenAt.get(String(row.id));
        if (
          table === SYNCED_KINDS[name].table &&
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
