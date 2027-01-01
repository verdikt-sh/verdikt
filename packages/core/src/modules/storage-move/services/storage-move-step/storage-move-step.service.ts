import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { MoveChecksDomainService } from "@repo/core/modules/storage-move/domain/services/move-checks/move-checks.domain-service";
import { REASON_FACTS } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import {
  type AgentFilesLeft,
  MOVE_DELAY_MS,
  type MovableItem,
  StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MoveReason,
  ProofOutcome,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { ProvenFilesService } from "@repo/core/modules/storage-move/services/proven-files/proven-files.service";
import type { MovableKind } from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";

const PROVEN: ProofOutcome = {
  kind: "proven",
  proof: { copyId: "", contents: "", bytes: 0, files: 0, isMasked: false },
  files: [],
};

export type StorageMoveWrites = Pick<
  StorageMoveRepositoryPort,
  "save" | "saveDurably"
>;

export interface MoveStep {
  item: MovableItem;
  known: StorageMoveAggregate | null;
  isAsked: () => Promise<boolean>;
  rolledBackAt: () => Promise<Date | null>;
}

interface Checked {
  reason: MoveReason | null;
  now: Date;
}

@Injectable()
export class StorageMoveStepService {
  public constructor(
    @Inject(STORAGE_MOVE_REPOSITORY)
    private readonly moves: StorageMoveWrites,
    @Inject(ProvenFilesService)
    private readonly files: Pick<ProvenFilesService, "keep" | "of">,
    private readonly checks: MoveChecksDomainService,
    private readonly clock: ClockService,
  ) {}

  public async advance(
    kind: MovableKind,
    step: MoveStep,
  ): Promise<StorageMoveAggregate> {
    const { item } = step;
    if (step.known?.isMoved === true) {
      return step.known;
    }
    if (step.known !== null) {
      await this.endCutLeaving(kind, step.known);
    }
    const move =
      step.known ??
      StorageMoveAggregate.follow({
        id: uuidV7(this.clock.now()),
        item,
        at: this.clock.now(),
      });
    move.describe(item);
    const standing = await this.standing(kind, move);
    if (standing.reason !== null) {
      return this.refused(move, standing.reason);
    }
    if (move.state === "waiting" && !move.isDue(standing.now)) {
      return move;
    }
    const rolledBackAt = await step.rolledBackAt();
    const outcome = await kind.prove(item);
    const { reason, now } = await this.proven(kind, { move, outcome });
    if (outcome.kind === "refused" || reason !== null) {
      return this.kept(kind, { move, reason: reason ?? "changed" });
    }
    move.proved({ proof: outcome.proof, rolledBackAt, at: now });
    await this.moves.save(move);
    await this.files.keep(move.id, outcome.files);
    if (move.isDue(now) && (await step.isAsked())) {
      await this.leave(kind, { move, step, now });
    }
    return move;
  }

  public async recover(
    kind: MovableKind,
    move: StorageMoveAggregate,
  ): Promise<void> {
    if (move.isMoved) {
      await kind.finish(move.id);
    } else {
      await this.endCutLeaving(kind, move);
    }
  }

  private async endCutLeaving(
    kind: MovableKind,
    move: StorageMoveAggregate,
  ): Promise<void> {
    if (move.state !== "leaving") {
      return;
    }
    const files = await this.files.of(move.id);
    if ((await kind.putBack(move, files)) === "gone") {
      move.takenAway(this.clock.now());
      await this.moves.saveDurably(move);
      return;
    }
    move.stayed("changed", this.clock.now());
    await this.moves.save(move);
  }

  private async leave(
    kind: MovableKind,
    {
      move,
      step,
      now,
    }: { move: StorageMoveAggregate; step: MoveStep; now: Date },
  ): Promise<void> {
    const { proof } = move;
    if (proof === null) {
      return;
    }
    move.leave(now);
    await this.moves.saveDurably(move);
    const reason = await kind.takeAway({
      moveId: move.id,
      item: step.item,
      proof,
      confirm: (agentFiles) => this.confirm(kind, { move, step, agentFiles }),
    });
    if (reason !== null) {
      move.stayed(reason, this.clock.now());
      await this.moves.save(move);
    }
  }

  private async confirm(
    kind: MovableKind,
    {
      move,
      step,
      agentFiles,
    }: {
      move: StorageMoveAggregate;
      step: MoveStep;
      agentFiles: AgentFilesLeft;
    },
  ): Promise<MoveReason | null> {
    if (!(await step.isAsked())) {
      return "no-longer-asked";
    }
    const { reason, now } = await this.proven(kind, { move, outcome: PROVEN });
    if (reason === null) {
      move.left(agentFiles, now);
      await this.moves.saveDurably(move);
    }
    return reason;
  }

  private async standing(
    kind: MovableKind,
    move: StorageMoveAggregate,
  ): Promise<Checked> {
    const facts = await kind.facts(move);
    const leavesAt = this.leavesAt(move, facts.now);
    return {
      reason: this.checks.standing({ ...facts, leavesAt }),
      now: facts.now,
    };
  }

  private async proven(
    kind: MovableKind,
    { move, outcome }: { move: StorageMoveAggregate; outcome: ProofOutcome },
  ): Promise<Checked> {
    const facts = await kind.facts(move);
    const leavesAt = this.leavesAt(move, facts.now);
    return {
      reason: this.checks.proven({ ...facts, outcome, leavesAt }),
      now: facts.now,
    };
  }

  private leavesAt({ leavesAt }: StorageMoveAggregate, now: Date): number {
    return Math.max(
      now.getTime(),
      leavesAt?.getTime() ?? now.getTime() + MOVE_DELAY_MS,
    );
  }

  private async kept(
    kind: MovableKind,
    { move, reason }: { move: StorageMoveAggregate; reason: MoveReason },
  ): Promise<StorageMoveAggregate> {
    const refused = await this.refused(move, reason);
    const { answeredBySending } = REASON_FACTS[reason];
    if (answeredBySending !== null) {
      await kind.sending?.send(move, answeredBySending);
    }
    return refused;
  }

  private async refused(
    move: StorageMoveAggregate,
    reason: MoveReason,
  ): Promise<StorageMoveAggregate> {
    move.refused(reason, this.clock.now());
    await this.moves.save(move);
    return move;
  }
}
