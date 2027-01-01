import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import type {
  ForgottenTasks,
  SentCosts,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import {
  sharedNameOf,
  sharedSlotOf,
} from "@repo/core/modules/cost/mappers/shared-cost.mapper";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type {
  SharedCostSession,
  SharedCostSlot,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SessionService } from "@repo/core/modules/session/session.service";

const MOST_GAPS = 50;

type CostsOf = Pick<CostExchangeAggregate, "memberId" | "orgId">;

interface CountedSession {
  taskId: string;
  agent: string;
  isPersonal: boolean;
}

export interface CostPage {
  limit: number;
  withTitles: boolean;
}

export interface WaitingCosts {
  slots: SharedCostSlot[];
  sessions: SharedCostSession[];
  sent: SentCosts;
}

function digestOf(session: SharedCostSession): string {
  return createHash("sha256").update(JSON.stringify(session)).digest("hex");
}

@Injectable()
export class CostOutboxService {
  public constructor(
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
  ) {}

  public async toForget(orgId: string, limit: number): Promise<ForgottenTasks> {
    const rows = await this.db
      .selectFrom("cost_forget_outbox")
      .select(["task_id", "revision"])
      .where("org_id", "=", orgId)
      .orderBy("task_id")
      .limit(limit)
      .execute();
    return {
      orgId,
      tasks: rows.map(({ task_id, revision }) => ({
        taskId: task_id,
        revision,
      })),
    };
  }

  public async countWaiting(orgId: string): Promise<number> {
    const { count } = await this.db
      .selectFrom("cost_slot_outbox")
      .innerJoin("cost_place", "cost_place.id", "cost_slot_outbox.place_id")
      .innerJoin("cost_exchange", (join) =>
        join
          .onRef("cost_exchange.org_id", "=", "cost_place.org_id")
          .onRef("cost_exchange.member_id", "=", "cost_place.member_id"),
      )
      .select(({ fn }) => fn.countAll<number | string>().as("count"))
      .where("cost_place.org_id", "=", orgId)
      .executeTakeFirstOrThrow();
    return Number(count);
  }

  public async waiting(
    of: CostsOf,
    { limit, withTitles }: CostPage,
  ): Promise<WaitingCosts> {
    const rows = await this.db
      .selectFrom("cost_slot_outbox")
      .innerJoin("cost_slot", (join) =>
        join
          .onRef("cost_slot.place_id", "=", "cost_slot_outbox.place_id")
          .onRef("cost_slot.slot_at", "=", "cost_slot_outbox.slot_at"),
      )
      .innerJoin("cost_place", "cost_place.id", "cost_slot.place_id")
      .selectAll("cost_place")
      .selectAll("cost_slot")
      .select("cost_slot_outbox.revision")
      .where("cost_place.org_id", "=", of.orgId)
      .where("cost_place.member_id", "=", of.memberId)
      .orderBy("cost_slot.slot_at")
      .orderBy("cost_slot.place_id")
      .limit(limit)
      .execute();
    const sessions = await this.changedSessions(of, { limit, withTitles });
    return {
      slots: rows.map(sharedSlotOf),
      sessions: sessions.map(({ session }) => session),
      sent: {
        orgId: of.orgId,
        slots: rows.map(({ place_id, slot_at, revision }) => ({
          placeId: place_id,
          slotAt: slot_at,
          revision,
        })),
        sessions: sessions.map(({ session, digest }) => ({
          sessionId: session.sessionId,
          taskId: session.taskId,
          agent: session.agent,
          digest,
        })),
      },
    };
  }

  private async changedSessions(
    of: CostsOf,
    { limit, withTitles }: CostPage,
  ): Promise<{ session: SharedCostSession; digest: string }[]> {
    const gaps = await this.db
      .selectFrom("cost_gap")
      .selectAll()
      .where("org_id", "=", of.orgId)
      .where("member_id", "=", of.memberId)
      .where("received", "=", false)
      .orderBy("from_at")
      .orderBy("id")
      .execute();
    const sent = await this.db
      .selectFrom("cost_session_sent")
      .select(["session_id", "task_id", "agent", "digest"])
      .where("org_id", "=", of.orgId)
      .execute();
    const counted = await this.counted(of, [...sent, ...gaps]);
    const titles = await this.sessions.titlesOf(
      withTitles ? [...counted.keys()] : [],
    );
    const known = new Map(sent.map((row) => [row.session_id, row.digest]));
    const gapsOf = Map.groupBy(gaps, ({ session_id }) => session_id);
    return [...counted]
      .map(([sessionId, { taskId, agent, isPersonal }]) => {
        const session: SharedCostSession = {
          sessionId,
          taskId,
          agent,
          title: isPersonal
            ? null
            : sharedNameOf(titles.get(sessionId) ?? null),
          gaps: (gapsOf.get(sessionId) ?? []).slice(-MOST_GAPS).map((gap) => ({
            reason: gap.reason,
            missing: gap.missing === "part" ? "part" : "all",
            from: gap.from_at.toISOString(),
            to: gap.to_at.toISOString(),
          })),
        };
        return { session, digest: digestOf(session) };
      })
      .filter(({ session, digest }) => known.get(session.sessionId) !== digest)
      .slice(0, limit);
  }

  private async counted(
    { orgId, memberId }: CostsOf,
    uncounted: readonly {
      session_id: string;
      task_id: string;
      agent: string;
    }[],
  ): Promise<Map<string, CountedSession>> {
    const places = await this.db
      .selectFrom("cost_place")
      .select(["session_id", "task_id", "agent"])
      .select(({ fn }) => fn.max("flow_personal").as("flow_personal"))
      .where("org_id", "=", orgId)
      .where("member_id", "=", memberId)
      .where("received", "=", false)
      .groupBy(["session_id", "task_id", "agent"])
      .execute();
    const counted = new Map(
      places.map((row) => [
        row.session_id,
        {
          taskId: row.task_id,
          agent: row.agent,
          isPersonal: row.flow_personal,
        },
      ]),
    );
    const others = uncounted.filter(
      ({ session_id }) => !counted.has(session_id),
    );
    if (others.length > 0) {
      const steps = await this.flows.costStepsOf([
        ...new Set(others.map(({ session_id }) => session_id)),
      ]);
      for (const { session_id, task_id, agent } of others) {
        counted.set(session_id, {
          taskId: task_id,
          agent,
          isPersonal: steps.get(session_id)?.flowPersonal === true,
        });
      }
    }
    return counted;
  }
}
