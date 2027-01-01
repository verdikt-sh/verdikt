import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  isServerWide,
  ServerSkillUsesRefusedException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SKILL_USE_UPLOAD_REPOSITORY,
  type SkillUseUploadRepositoryPort,
} from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import { SkillUseSharingDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-sharing/skill-use-sharing.domain-service";
import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import { SkillUseRecordedEvent } from "@repo/core/modules/skill-use/domain/skill-use/skill-use-recorded.event";
import type {
  SharedFlowStepStart,
  SharedSkillUse,
  SharingScope,
  SkillUseEntry,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import {
  type PlacedLine,
  type SkillUseBatch,
  SkillUseBatchService,
} from "@repo/core/modules/skill-use/services/skill-use-batch/skill-use-batch.service";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import {
  FLOW_STEP_STARTS_FEATURE,
  SKILL_USES_FEATURE,
} from "@repo/server-contract/protocol";

const MOST_ASKS = 64;

interface UploadKind<Line extends { id: string }> {
  name: "skill uses" | "flow step starts";
  one: "skill use" | "flow step start";
  sharedOf: (entry: SkillUseEntry, scope: SharingScope) => Line | null;
  append: (
    orgId: string,
    lines: readonly Line[],
  ) => Promise<{ unfit: readonly string[] }>;
}

interface Reach {
  settled: number;
  searched: number;
}

interface Reaches {
  release: string | null;
  uses: Reach;
  starts: Reach;
}

interface Round<Line extends { id: string }> {
  orgId: string;
  kind: UploadKind<Line>;
  reach: Reach;
  asks: number;
  taking: boolean;
  stopped: boolean;
  refused: Map<string, Error>;
}

function settle(reach: Reach, end: number): void {
  reach.settled = end;
}

type UploadEvent =
  | SkillUseRecordedEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | SendingChangedEvent
  | SyncOrganisationAttachedEvent;

@EventsHandler(
  SkillUseRecordedEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
  SendingChangedEvent,
  SyncOrganisationAttachedEvent,
)
@Injectable()
export class SkillUseUploadService
  implements IEventHandler<UploadEvent>, OnModuleInit
{
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.drain());
  private readonly reaches = new Map<string, Reaches>();
  private closed = false;

  private readonly uses: UploadKind<SharedSkillUse> = {
    name: "skill uses",
    one: "skill use",
    sharedOf: (entry, scope) =>
      entry.kind === "skill use" ? this.sharing.shared(entry.use, scope) : null,
    append: (orgId, lines) =>
      this.server.callSkillUses({
        orgId,
        send: (skillUses, session) => skillUses.append(session, lines),
      }),
  };

  private readonly starts: UploadKind<SharedFlowStepStart> = {
    name: "flow step starts",
    one: "flow step start",
    sharedOf: (entry, scope) =>
      entry.kind === "flow step start"
        ? this.sharing.sharedFlowStepStart(entry.start, scope)
        : null,
    append: (orgId, lines) =>
      this.server.callSkillUses({
        orgId,
        send: (skillUses, session) =>
          skillUses.appendFlowStepStarts(session, lines),
      }),
  };

  public constructor(
    @Inject(SKILL_USE_UPLOAD_REPOSITORY)
    private readonly uploads: SkillUseUploadRepositoryPort,
    private readonly batches: SkillUseBatchService,
    private readonly sharing: SkillUseSharingDomainService,
    private readonly server: ServerService,
    private readonly sync: SyncService,
    private readonly clock: ClockService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "skill-use-upload" });
  }

  public onModuleInit(): void {
    this.storage.holdWith({
      kind: "usage",
      held: async (orgId) => ({
        count: await this.waiting(orgId),
        bytes: null,
      }),
    });
  }

  public handle(_event: UploadEvent): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    return this.rounds.run().catch((error: unknown) => {
      this.logger.error("a round of skill use uploads failed", { err: error });
    });
  }

  public beforeApplicationShutdown(): void {
    this.closed = true;
  }

  private async drain(): Promise<void> {
    for (const { orgId, link } of await this.server.connections()) {
      if (
        link === "reachable" &&
        (await this.mayUpload(orgId)) &&
        (await this.sync.isAttached(orgId))
      ) {
        await this.drainFor(orgId);
      }
    }
  }

  private async drainFor(orgId: string): Promise<void> {
    const upload =
      (await this.uploads.getById(orgId)) ??
      SkillUseUploadAggregate.start({ orgId, at: this.clock.now() });
    await this.sendPastAgain(upload);
    const { offset } = upload;
    const reaches = this.reachesOf(orgId, offset);
    const answers = await this.shipped(orgId, {
      kind: this.uses,
      reach: reaches.uses,
    });
    if (answers && (await this.mayUpload(orgId))) {
      await (this.server.offers(orgId, FLOW_STEP_STARTS_FEATURE)
        ? this.shipped(orgId, { kind: this.starts, reach: reaches.starts })
        : this.leftBehind(orgId, reaches.starts));
    }
    const settled = Math.min(reaches.uses.settled, reaches.starts.settled);
    if (settled > offset) {
      upload.advance(settled, this.clock.now());
      await this.uploads.save(upload);
    }
  }

  private reachesOf(orgId: string, offset: number): Reaches {
    const release = this.server.releaseOf(orgId);
    const kept = this.reaches.get(orgId) ?? null;
    if (kept?.release === release) {
      return kept;
    }
    const uses = kept?.uses.settled ?? offset;
    const starts = kept?.starts.settled ?? offset;
    const reaches: Reaches = {
      release,
      uses: { settled: uses, searched: uses },
      starts: { settled: starts, searched: starts },
    };
    this.reaches.set(orgId, reaches);
    return reaches;
  }

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.closed &&
      this.server.offers(orgId, SKILL_USES_FEATURE) &&
      (await this.storage.takes(orgId, "usage"))
    );
  }

  private async sendPastAgain(upload: SkillUseUploadAggregate): Promise<void> {
    const { orgId } = upload;
    const asked = await this.storage.pastOwed(orgId, "usage");
    if (asked === null) {
      return;
    }
    if (upload.offset > 0) {
      upload.startOver(this.clock.now());
      await this.uploads.save(upload);
    }
    this.reaches.delete(orgId);
    await this.storage.pastSent({ orgId, kind: "usage", asked });
  }

  private async waiting(orgId: string): Promise<number> {
    let from = (await this.uploads.getById(orgId))?.offset ?? 0;
    let count = 0;
    for (;;) {
      const { lines, end } = await this.batches.readFrom({
        orgId,
        from,
        sharedOf: (entry, scope) =>
          this.uses.sharedOf(entry, scope) ??
          this.starts.sharedOf(entry, scope),
      });
      count += lines.length;
      if (end === from) {
        return count;
      }
      from = end;
    }
  }

  private async leftBehind(orgId: string, reach: Reach): Promise<void> {
    const { sharedOf } = this.starts;
    let count = 0;
    let from = -1;
    while (from < reach.settled) {
      from = reach.settled;
      const { lines, end } = await this.batches.readFrom({
        orgId,
        from,
        sharedOf,
      });
      count += lines.length;
      settle(reach, end);
    }
    if (count > 0) {
      this.logger.info(
        "flow step starts are left behind, the server does not take them",
        { starts: count },
      );
    }
  }

  private async shipped<Line extends { id: string }>(
    orgId: string,
    { kind, reach }: Pick<Round<Line>, "kind" | "reach">,
  ): Promise<boolean> {
    const round: Round<Line> = {
      orgId,
      kind,
      reach,
      asks: 0,
      taking: false,
      stopped: false,
      refused: new Map(),
    };
    if (reach.searched <= reach.settled || (await this.foundTaken(round))) {
      await this.settledAll(round);
    }
    const [error] = round.refused.values();
    if (!round.taking && error !== undefined) {
      const count = round.refused.size;
      this.logger.warn(
        `the server refused a batch of ${kind.name}, which waits for a server that takes it`,
        kind.name === "skill uses"
          ? { err: error, uses: count }
          : { err: error, starts: count },
      );
    }
    return !round.stopped;
  }

  private async settledAll<Line extends { id: string }>(
    round: Round<Line>,
  ): Promise<void> {
    const { reach } = round;
    let from = -1;
    while (from < reach.settled) {
      from = reach.settled;
      const batch = await this.batchAt(round, from);
      if (!(await this.settled(round, batch.lines))) {
        return;
      }
      settle(reach, batch.end);
    }
  }

  private async settled<Line extends { id: string }>(
    round: Round<Line>,
    lines: readonly PlacedLine<Line>[],
  ): Promise<boolean> {
    let left = lines;
    let size = lines.length;
    for (;;) {
      const [head] = left;
      if (head === undefined) {
        return true;
      }
      const refusal = round.refused.get(head.line.id);
      if (refusal !== undefined) {
        if (!round.taking && !(await this.foundTaken(round))) {
          return false;
        }
        this.logger.warn(`a ${round.kind.one} the server refused stays here`, {
          id: head.line.id,
          err: refusal,
        });
        settle(round.reach, head.end);
        left = left.slice(1);
        continue;
      }
      const piece = left.slice(0, size);
      const answer = await this.answerTo(round, piece);
      if (answer === "none") {
        return false;
      }
      if (answer === "refused") {
        size = Math.ceil(piece.length / 2);
        continue;
      }
      settle(round.reach, piece.at(-1)?.end ?? head.end);
      left = left.slice(piece.length);
      size *= 2;
    }
  }

  private async foundTaken<Line extends { id: string }>(
    round: Round<Line>,
  ): Promise<boolean> {
    const { reach } = round;
    reach.searched = Math.max(reach.searched, reach.settled);
    let asked = false;
    let from = -1;
    while (from < reach.searched) {
      from = reach.searched;
      const { lines, end } = await this.batchAt(round, from);
      for (const placed of lines) {
        asked = true;
        if (!round.refused.has(placed.line.id)) {
          const answer = await this.answerTo(round, [placed]);
          if (round.taking || answer === "none") {
            return round.taking;
          }
        }
        reach.searched = placed.end;
      }
      reach.searched = end;
    }
    return asked ? false : this.takesFirst(round);
  }

  private async takesFirst<Line extends { id: string }>(
    round: Round<Line>,
  ): Promise<boolean> {
    const { lines } = await this.batchAt(round, round.reach.settled);
    const [first] = lines;
    if (first === undefined) {
      return true;
    }
    if (!round.refused.has(first.line.id)) {
      await this.answerTo(round, [first]);
    }
    return round.taking;
  }

  private batchAt<Line extends { id: string }>(
    { orgId, kind }: Round<Line>,
    from: number,
  ): Promise<SkillUseBatch<Line>> {
    return this.batches.readFrom({ orgId, from, sharedOf: kind.sharedOf });
  }

  private async answerTo<Line extends { id: string }>(
    round: Round<Line>,
    placed: readonly PlacedLine<Line>[],
  ): Promise<"taken" | "refused" | "none"> {
    const { orgId, kind } = round;
    if (round.asks === MOST_ASKS || !(await this.mayUpload(orgId))) {
      return "none";
    }
    round.asks += 1;
    const lines = placed.map(({ line }) => line);
    try {
      const { unfit } = await kind.append(orgId, lines);
      for (const id of unfit) {
        this.logger.warn(`a ${kind.one} the server would refuse stays here`, {
          id,
        });
      }
      round.taking ||= unfit.length < lines.length;
      return "taken";
    } catch (error) {
      if (error instanceof ServerSkillUsesRefusedException) {
        const [only] = lines;
        if (lines.length === 1 && only !== undefined) {
          round.refused.set(only.id, error);
        }
        return "refused";
      }
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info(`${kind.name} wait for the server`, { err: error });
      round.stopped = true;
      return "none";
    }
  }
}
