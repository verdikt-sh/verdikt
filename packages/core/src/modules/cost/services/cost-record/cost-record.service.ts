import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { ReplyTokens } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import type {
  CostOwner,
  CostSkill,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import { CostCountingDomainService } from "@repo/core/modules/cost/domain/services/cost-counting/cost-counting.domain-service";
import { PriceDomainService } from "@repo/core/modules/cost/domain/services/price/price.domain-service";
import type { ConversationReading } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.types";
import { CostOwnerService } from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import {
  type FlowCostStep,
  FlowService,
} from "@repo/core/modules/flow/flow.service";
import type { SessionConversationPlace } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface ReadPosition {
  cursor: string;
  settledAt: Date | null;
}

interface SaidReply {
  session: SessionConversationPlace;
  owner: CostOwner;
  reply: ReplyTokens;
}

interface PlaceFacts {
  steps: ReadonlyMap<string, FlowCostStep>;
  skills: ReadonlyMap<string, CostSkill>;
}

function skillKey(taskId: string, name: string): string {
  return `${taskId}:${name}`;
}

@Injectable()
export class CostRecordService {
  public constructor(
    @Inject(COST_ENTRY_REPOSITORY)
    private readonly costs: CostEntryRepositoryPort,
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly owners: CostOwnerService,
    private readonly counting: CostCountingDomainService,
    private readonly prices: PriceDomainService,
    private readonly agents: AgentProviderService,
    private readonly flows: FlowService,
    private readonly skills: SkillService,
    private readonly worktrees: WorktreeService,
    private readonly clock: ClockService,
    private readonly changes: CostWatchService,
  ) {}

  public async positionsOf(
    conversationFiles: readonly string[],
  ): Promise<Map<string, ReadPosition>> {
    const rows = await readList(conversationFiles, (asked) =>
      this.db
        .selectFrom("cost_cursor")
        .selectAll()
        .where("conversation_file", "in", asked)
        .execute(),
    );
    return new Map(
      rows.map((row) => [
        row.conversation_file,
        {
          cursor: row.cursor_json,
          settledAt: row.settled ? row.read_at : null,
        },
      ]),
    );
  }

  public async record(readings: readonly ConversationReading[]): Promise<void> {
    const at = this.clock.now();
    const costs = await this.owners.costsOf(
      readings.flatMap(({ conversation }) =>
        conversation.sessions.map(({ taskId }) => taskId),
      ),
    );
    const said = readings.flatMap(({ conversation, reading }) => {
      const sessions = new Map(
        conversation.sessions.flatMap((session) => {
          const known = costs.get(session.taskId) ?? null;
          return known === null
            ? []
            : [[session.sessionId, { session, ...known }]];
        }),
      );
      return reading.replies.flatMap((reply): SaidReply[] => {
        const id = this.counting.sessionOf(conversation.holds, reply);
        const had = sessions.get(id ?? "") ?? null;
        return had === null || reply.at < had.countedSince
          ? []
          : [{ session: had.session, owner: had.owner, reply }];
      });
    });
    const entries = await this.entriesOf(said);
    await this.costs.record({
      entries,
      spaces: [...costs.values()].map(({ owner, countedSince }) => ({
        orgId: owner.orgId,
        countedSince,
      })),
      reads: readings.flatMap(({ conversation, reading }) => {
        const { conversationFile } = conversation;
        const { cursor } = reading;
        return conversationFile === null || cursor === null
          ? []
          : [{ conversationFile, cursor, at }];
      }),
    });
    if (entries.length > 0) {
      this.changes.counted();
    }
  }

  public async priceUnpriced(entries: readonly string[]): Promise<void> {
    const unpriced = await this.costs.findByIds(entries);
    const priced = unpriced.filter((entry) => {
      this.price(entry);
      return entry.usdNanos !== null;
    });
    if (priced.length > 0) {
      await this.costs.save(priced);
      this.changes.counted();
    }
  }

  private async entriesOf(
    said: readonly SaidReply[],
  ): Promise<CostEntryAggregate[]> {
    if (said.length === 0) {
      return [];
    }
    const known = await this.costs.findByIds(said.map(({ reply }) => reply.id));
    const steps = await this.flows.costStepsOf([
      ...new Set(said.map(({ session }) => session.sessionId)),
    ]);
    const facts: PlaceFacts = {
      steps,
      skills: await this.skillsOf(said),
    };
    const entries = new Map(known.map((entry) => [entry.id, entry]));
    const changed = new Set<CostEntryAggregate>();
    for (const each of said) {
      const { session, reply } = each;
      const entry = entries.get(reply.id) ?? null;
      if (entry === null) {
        const recorded = this.recorded(each, facts);
        entries.set(reply.id, recorded);
        changed.add(recorded);
      } else if (entry.raise(session.sessionId, reply)) {
        changed.add(entry);
      }
    }
    for (const entry of changed) {
      this.price(entry);
    }
    return [...changed];
  }

  private price(entry: CostEntryAggregate): void {
    entry.priced(
      this.prices.nanosOf(
        { ...entry.counted, at: entry.at, model: entry.place.model },
        this.agents.costOf(entry.place.agent)?.prices ?? null,
      ),
    );
  }

  private recorded(
    { session, owner, reply }: SaidReply,
    { steps, skills }: PlaceFacts,
  ): CostEntryAggregate {
    const { sessionId, taskId, agent } = session;
    const played = steps.get(sessionId) ?? null;
    const attributed =
      reply.skill === null
        ? null
        : (skills.get(skillKey(taskId, reply.skill)) ?? null);
    const stepSkill = played?.skill ?? null;
    return CostEntryAggregate.record({
      reply,
      place: {
        owner,
        taskId,
        sessionId,
        step:
          played === null
            ? null
            : {
                runId: played.runId,
                seq: played.seq,
                attempt: played.attempt,
                flow: played.flow,
                flowPersonal: played.flowPersonal,
                name: played.name,
              },
        skill:
          stepSkill === null
            ? attributed
            : { name: stepSkill, personal: played?.skillPersonal === true },
        agent,
        model: reply.model,
      },
    });
  }

  private async skillsOf(
    said: readonly SaidReply[],
  ): Promise<Map<string, CostSkill>> {
    const named = said.flatMap(({ session: { taskId }, reply }) =>
      reply.skill === null ? [] : [{ taskId, name: reply.skill }],
    );
    const known = await readList(
      named.map(({ taskId }) => taskId),
      (asked) =>
        this.db
          .selectFrom("cost_place")
          .select(["task_id", "skill", "skill_personal"])
          .where("task_id", "in", asked)
          .where("skill", "is not", null)
          .where("received", "=", false)
          .distinct()
          .execute(),
    );
    const levels = new Map(
      known.map(({ task_id, skill, skill_personal }) => [
        skillKey(task_id, skill ?? ""),
        skill_personal,
      ]),
    );
    const skills = new Map<string, CostSkill>();
    for (const { taskId, name } of named) {
      const key = skillKey(taskId, name);
      if (!skills.has(key)) {
        skills.set(key, {
          name,
          personal: levels.get(key) ?? (await this.isPersonal(taskId, name)),
        });
      }
    }
    return skills;
  }

  private async isPersonal(taskId: string, name: string): Promise<boolean> {
    try {
      const repo = await this.worktrees.repoPlaceOf(taskId);
      const level = await this.skills.levelOf(repo?.repoId ?? null, name);
      return level === "personal";
    } catch {
      return true;
    }
  }
}
