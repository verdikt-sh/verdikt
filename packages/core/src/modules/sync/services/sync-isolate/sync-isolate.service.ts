import { Injectable } from "@nestjs/common";
import {
  deletesRow,
  type SyncOutbox,
  type SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SyncPushPageDomainService } from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import { SERVER_TROUBLE_AFTER } from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { SYNCED_KINDS } from "@repo/core/modules/sync/domain/synced-kind/synced-kind.catalog";
import {
  isIgnored,
  UNSENT_RULES,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import type { UnsentReason } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import {
  type CarriedEntry,
  SyncDocumentCarryService,
} from "@repo/core/modules/sync/services/sync-document-carry/sync-document-carry.service";
import {
  isStopped,
  type SyncPass,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncPushService } from "@repo/core/modules/sync/services/sync-push/sync-push.service";
import type {
  Pushed,
  SendFailure,
} from "@repo/core/modules/sync/services/sync-push/sync-push.types";
import type { AnsweredMutation } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import {
  FAILURE_REASONS,
  refusalReasonOf,
} from "@repo/core/modules/sync/services/sync-unsent/refusal-reasons.config";

export interface UnsentEntry {
  entry: SyncOutboxEntry;
  reason: UnsentReason;
  answer: AnsweredMutation | null;
}

export interface SendTarget {
  outbox: SyncOutbox;
  passed(entries: readonly SyncOutboxEntry[]): Promise<void>;
  dropped(entries: readonly SyncOutboxEntry[]): Promise<void>;
  givenBack(refused: readonly UnsentEntry[]): Promise<void>;
  unsent(unsent: readonly UnsentEntry[]): Promise<void>;
  answered(): void;
  saved(): Promise<void>;
  meanwhile(): Promise<void>;
}

export interface SendInput {
  target: SendTarget;
  entries: readonly SyncOutboxEntry[];
  counts: boolean;
}

export function triedKeyOf(
  { name }: SyncOutbox,
  { args }: SyncOutboxEntry,
): string {
  return `${name}:${args.id}:${args.updatedAt}`;
}

@Injectable()
export class SyncIsolateService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly pushes: SyncPushService,
    private readonly carrier: SyncDocumentCarryService,
    private readonly pages: SyncPushPageDomainService,
    private readonly pokes: SyncPokeService,
    private readonly retries: SyncRetryService,
    private readonly sync: SyncSessionService,
    private readonly comments: CommentService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async send(pass: SyncPass, input: SendInput): Promise<boolean> {
    if (!SYNCED_KINDS[input.target.outbox.name].carriesContent) {
      return this.push(pass, input);
    }
    let left = input.entries;
    while (left.length > 0) {
      const carried = await this.carrying(pass, { ...input, entries: left });
      if (carried === null) {
        return false;
      }
      left = left.slice(carried.length);
      const entries = await this.carried(pass, { input, carried });
      if (entries === null || !(await this.push(pass, { ...input, entries }))) {
        return false;
      }
    }
    return true;
  }

  private async carrying(
    pass: SyncPass,
    { target, entries }: SendInput,
  ): Promise<CarriedEntry[] | null> {
    const { orgId, signal } = pass;
    const heldBefore = this.retries.sendsHeld(orgId);
    const carried = this.carrier.carry(pass, entries);
    const ended = Promise.allSettled([carried]).then(() => true);
    let heard = pass.nudge.count;
    while (
      !(await Promise.race([
        ended,
        pass.nudge.after(heard).then(() => isStopped(signal)),
      ]))
    ) {
      heard = pass.nudge.count;
      await target.meanwhile();
    }
    const group = await carried;
    const holds = !heldBefore && this.retries.sendsHeld(orgId);
    return isStopped(signal) || holds ? null : group;
  }

  private async carried(
    pass: SyncPass,
    { input, carried }: { input: SendInput; carried: readonly CarriedEntry[] },
  ): Promise<SyncOutboxEntry[] | null> {
    const { target } = input;
    await target.dropped(
      carried
        .filter(
          ({ outcome: { kind } }) => kind === "moved" || kind === "held-back",
        )
        .map(({ entry }) => entry),
    );
    await target.unsent(
      carried.flatMap(({ entry, outcome }) =>
        outcome.kind === "unsent"
          ? [{ entry, reason: outcome.reason, answer: null }]
          : [],
      ),
    );
    let goesOn = true;
    for (const { entry, outcome } of carried) {
      if (outcome.kind === "failed" && goesOn) {
        const reason = await this.blamed(pass, outcome.failure);
        goesOn =
          reason !== null &&
          (await this.failed(pass, { input, entry, reason }));
      }
    }
    return goesOn
      ? carried
          .filter(({ outcome }) => outcome.kind === "carried")
          .map(({ entry }) => entry)
      : null;
  }

  private async push(pass: SyncPass, input: SendInput): Promise<boolean> {
    const { organisation, signal } = pass;
    const { target } = input;
    const { name } = target.outbox;
    const waiting = [input.entries];
    let sentAgain = false;
    for (;;) {
      const entries = waiting.shift();
      if (entries === undefined) {
        return true;
      }
      if (signal.aborted) {
        return false;
      }
      const { kept, tooLarge } = this.pages.pageOf({
        clientId: organisation.clientId,
        firstId: organisation.lastMutationId + 1,
        name,
        rows: entries.map(({ args }) => args),
      });
      const [first] = entries;
      if (tooLarge !== null && first !== undefined) {
        this.logger.warn(
          "a change is too large for the server and stays on this device",
          { name, id: first.args.id },
        );
        await target.unsent([
          { entry: first, reason: "too-large", answer: null },
        ]);
        waiting.unshift(entries.slice(1));
        continue;
      }
      const sent = entries.slice(0, kept.length);
      if (sent.length < entries.length) {
        waiting.unshift(entries.slice(sent.length));
      }
      if (sent.length === 0) {
        continue;
      }
      const pushed = await this.pushes.push(organisation, {
        name,
        rows: kept,
        signal,
      });
      if (pushed.ok) {
        await this.answered(pass, { input, sent, pushed });
        continue;
      }
      const reason = await this.blamed(pass, pushed);
      if (reason === null) {
        return false;
      }
      if (pushed.failure === "lost" && input.counts && !sentAgain) {
        sentAgain = true;
        waiting.unshift(sent);
        continue;
      }
      if (sent.length > 1) {
        const half = Math.ceil(sent.length / 2);
        waiting.unshift(sent.slice(0, half), sent.slice(half));
        continue;
      }
      const goesOn = await this.failed(pass, { input, entry: sent[0], reason });
      if (!goesOn) {
        return false;
      }
    }
  }

  private async answered(
    pass: SyncPass,
    {
      input: { target },
      sent,
      pushed,
    }: { input: SendInput; sent: readonly SyncOutboxEntry[]; pushed: Pushed },
  ): Promise<void> {
    const { organisation } = pass;
    const { name } = target.outbox;
    const at = this.clock.now();
    organisation.pushed(pushed.lastMutationId, at);
    this.pokes.announced(organisation.orgId, pushed.reached);
    const saves = pushed.answers.some(({ outcome }) => outcome === "applied");
    if (saves) {
      organisation.synced(at);
    }
    this.retries.writesAnswered(organisation.orgId);
    target.answered();
    const passed: SyncOutboxEntry[] = [];
    const dropped: SyncOutboxEntry[] = [];
    const unsent: UnsentEntry[] = [];
    const threads = await this.threadsHere(name, sent);
    const givenBack: UnsentEntry[] = [];
    const { whenRefused } = SYNCED_KINDS[name];
    for (const [index, entry] of sent.entries()) {
      const answer = pushed.answers[index] ?? null;
      const reason =
        answer?.outcome === "refused" ? refusalReasonOf(answer.code) : null;
      if (reason === null) {
        passed.push(entry);
      } else if (
        whenRefused === "given-back" &&
        !UNSENT_RULES[reason].waitsForParent
      ) {
        givenBack.push({ entry, reason, answer });
      } else if (
        isIgnored({
          name,
          reason,
          deletes: deletesRow(entry),
          parentHere: threads.has(entry.args.id),
        })
      ) {
        this.logger.warn("the server refused a change", {
          mutation: answer?.id,
          code: answer?.code,
        });
        dropped.push(entry);
      } else {
        unsent.push({ entry, reason, answer });
      }
    }
    await target.unsent(unsent);
    await target.passed(passed);
    await target.dropped(dropped);
    if (givenBack.length > 0) {
      await target.givenBack(givenBack);
      organisation.replay(at);
    }
    if (saves) {
      await target.saved();
    }
    if (pushed.replayFrom !== null) {
      organisation.rewind(pushed.replayFrom);
    }
  }

  private async threadsHere(
    name: SyncOutbox["name"],
    sent: readonly SyncOutboxEntry[],
  ): Promise<ReadonlySet<string>> {
    return name === "commentThread.resolve"
      ? new Set(
          (
            await this.comments.threadTexts(sent.map(({ args }) => args.id))
          ).keys(),
        )
      : new Set();
  }

  private async blamed(
    pass: SyncPass,
    failure: SendFailure,
  ): Promise<UnsentReason | null> {
    const { organisation, orgId, signal } = pass;
    if (failure.failure === "stopped" || signal.aborted) {
      return null;
    }
    if (failure.failure === "failed") {
      return FAILURE_REASONS[failure.cause];
    }
    let retryAfterMs = failure.failure === "busy" ? failure.retryAfterMs : null;
    if (failure.failure === "lost") {
      const answer = await this.sync.pull({
        identity: organisation.writer,
        window: { after: organisation.cursor, limit: 1 },
        signal,
      });
      if (answer.ok) {
        return FAILURE_REASONS.timeout;
      }
      if (answer.failure === "busy") {
        retryAfterMs = answer.retryAfterMs;
      }
    }
    this.retries.holdSends(orgId, retryAfterMs);
    return null;
  }

  private async failed(
    pass: SyncPass,
    {
      input: { target, counts },
      entry,
      reason,
    }: {
      input: SendInput;
      entry: SyncOutboxEntry | undefined;
      reason: UnsentReason;
    },
  ): Promise<boolean> {
    if (entry === undefined) {
      return true;
    }
    await target.unsent([{ entry, reason, answer: null }]);
    if (!counts) {
      return true;
    }
    const failed = this.retries.writeFailed(pass.orgId, {
      row: `${target.outbox.name}:${entry.args.id}`,
      key: triedKeyOf(target.outbox, entry),
    });
    if (failed.length < SERVER_TROUBLE_AFTER) {
      return true;
    }
    this.logger.warn(
      "the server could not save several changes in a row, so the sends try one at a time",
      { reason },
    );
    this.retries.enterTrouble(pass.orgId, failed);
    this.retries.holdSends(pass.orgId, null);
    return false;
  }
}
