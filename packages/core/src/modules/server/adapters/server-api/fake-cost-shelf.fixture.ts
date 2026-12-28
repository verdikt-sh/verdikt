import type { FakeMutationLedger } from "@repo/core/modules/server/adapters/server-api/fake-mutation-ledger.fixture";
import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  AppendCostsInput,
  CostsAppended,
  CostsForgotten,
  ForgetCostsInput,
  ForgottenCosts,
  PullCostsInput,
  PulledCosts,
  RemoteCostSession,
  RemoteCostSlot,
  ServerCosts,
} from "@repo/core/modules/server/domain/server/server-costs.types";

type NumberedCosts = { seq: number; orgId: string; memberId: string } & (
  | { kind: "slot"; row: RemoteCostSlot }
  | { kind: "session"; row: RemoteCostSession }
  | { kind: "forgotten"; row: ForgottenCosts }
);

function ownerOf({ script, account }: Granted) {
  return {
    orgId: script.organisationId ?? "",
    memberId: memberIdOf(account.email),
    role: account.role,
  };
}

function withoutPersonalNames(slot: RemoteCostSlot): RemoteCostSlot {
  const { flowPersonal, skillPersonal } = slot;
  return {
    ...slot,
    flow: flowPersonal ? null : slot.flow,
    step: flowPersonal ? null : slot.step,
    skill: skillPersonal ? null : slot.skill,
  };
}

export class FakeCostShelf implements ServerCosts {
  private readonly kept = new Map<string, NumberedCosts>();

  public constructor(
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
    private readonly sequence: Pick<
      FakeMutationLedger,
      "announce" | "reachedBy" | "takeSequence"
    >,
  ) {}

  public loseAll(): void {
    this.kept.clear();
  }

  public async append(
    session: SessionKey,
    { slots, sessions }: AppendCostsInput,
  ): Promise<ServerAnswer<CostsAppended>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { orgId, memberId } = ownerOf(granted);
    for (const slot of slots) {
      this.kept.set([orgId, memberId, "slot", slot.id].join("/"), {
        seq: this.sequence.takeSequence(orgId),
        orgId,
        memberId,
        kind: "slot",
        row: withoutPersonalNames({ ...slot, memberId }),
      });
    }
    for (const one of sessions) {
      this.kept.set([orgId, memberId, "session", one.sessionId].join("/"), {
        seq: this.sequence.takeSequence(orgId),
        orgId,
        memberId,
        kind: "session",
        row: { ...one, memberId },
      });
    }
    this.sequence.announce(orgId);
    return {
      ok: true,
      value: { slots: slots.length, sessions: sessions.length },
    };
  }

  public async forget(
    session: SessionKey,
    { taskIds }: ForgetCostsInput,
  ): Promise<ServerAnswer<CostsForgotten>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { orgId, memberId } = ownerOf(granted);
    for (const taskId of taskIds) {
      for (const [key, one] of this.kept) {
        if (
          one.orgId === orgId &&
          one.memberId === memberId &&
          one.row.taskId === taskId
        ) {
          this.kept.delete(key);
        }
      }
      this.kept.set([orgId, memberId, "forgotten", taskId].join("/"), {
        seq: this.sequence.takeSequence(orgId),
        orgId,
        memberId,
        kind: "forgotten",
        row: { memberId, taskId },
      });
    }
    this.sequence.announce(orgId);
    return { ok: true, value: { tasks: taskIds.length } };
  }

  public async pull(
    session: SessionKey,
    { after, limit, who: asked }: PullCostsInput,
  ): Promise<ServerAnswer<PulledCosts>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { orgId, memberId, role } = ownerOf(granted);
    const who = role === "member" ? "me" : asked;
    const found = [...this.kept.values()]
      .filter(
        (one) =>
          one.orgId === orgId &&
          one.seq > after &&
          (who === "everyone" || one.memberId === memberId),
      )
      .toSorted((left, right) => left.seq - right.seq);
    const page = found.slice(0, limit);
    const isFull = page.length === limit;
    return {
      ok: true,
      value: {
        who,
        forgotten: page.flatMap((one) =>
          one.kind === "forgotten" ? [one.row] : [],
        ),
        slots: page.flatMap((one) => (one.kind === "slot" ? [one.row] : [])),
        sessions: page.flatMap((one) =>
          one.kind === "session" ? [one.row] : [],
        ),
        cursor:
          (isFull ? page.at(-1)?.seq : null) ?? this.sequence.reachedBy(orgId),
        more: isFull,
      },
    };
  }
}
