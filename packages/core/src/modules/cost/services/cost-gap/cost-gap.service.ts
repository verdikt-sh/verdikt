import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type {
  CostGap,
  HeardSession,
  KnownGap,
} from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import { CostGapDomainService } from "@repo/core/modules/cost/domain/services/cost-gap/cost-gap.domain-service";
import type { EndedReading } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.types";
import {
  CostOwnerService,
  type TaskCosts,
} from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import {
  type HeardConversation,
  type SessionConversationPlace,
  SessionService,
} from "@repo/core/modules/session/session.service";

interface HeardReplies {
  replies: ReadonlyMap<string, HeardConversation>;
  counted: ReadonlySet<string>;
  open: ReadonlyMap<string, KnownGap>;
}

function keyOf(sessionId: string, conversationId: string): string {
  return `${sessionId}:${conversationId}`;
}

@Injectable()
export class CostGapService {
  public constructor(
    @Inject(COST_ENTRY_REPOSITORY)
    private readonly costs: CostEntryRepositoryPort,
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly rule: CostGapDomainService,
    private readonly owners: CostOwnerService,
    private readonly sessions: SessionService,
    private readonly changes: CostWatchService,
  ) {}

  public async settle(
    ended: readonly EndedReading[],
    { begunAt }: { begunAt: Date },
  ): Promise<void> {
    if (ended.length === 0) {
      return;
    }
    const places = ended.flatMap(({ conversation }) => conversation.holders);
    const sessionIds = places.map(({ sessionId }) => sessionId);
    const replies = await this.sessions
      .conversationHistory()
      .lastRepliesOf(places);
    const heard = {
      replies: new Map(
        replies.map((each) => [
          keyOf(each.sessionId, each.conversationId),
          each,
        ]),
      ),
      counted: await this.countedAmong(sessionIds),
      open: await this.openAmong(sessionIds),
    };
    const costs = await this.owners.costsOf(places.map(({ taskId }) => taskId));
    const gaps = ended.flatMap((reading) =>
      this.gapsOf(reading, { costs, heard }),
    );
    await this.costs.settle({
      at: begunAt,
      read: ended.flatMap(({ conversation, untold }) =>
        untold === null ? (conversation.conversationFile ?? []) : [],
      ),
      spaces: gaps.flatMap(({ owner, taskId }) => {
        const known = costs.get(taskId) ?? null;
        return known === null
          ? []
          : [{ orgId: owner.orgId, countedSince: known.countedSince }];
      }),
      gaps,
      closed: ended.flatMap(({ conversation }) =>
        conversation.holders.map(({ sessionId }) => ({
          sessionId,
          conversationId: conversation.conversationId,
        })),
      ),
    });
    if (gaps.length > 0 || heard.open.size > 0) {
      this.changes.counted();
    }
  }

  private gapsOf(
    { conversation, untold, unread, readAt, lastToldAt }: EndedReading,
    {
      costs,
      heard,
    }: { costs: ReadonlyMap<string, TaskCosts>; heard: HeardReplies },
  ): CostGap[] {
    const { conversationId, conversationFile, agent, holds } = conversation;
    const holders = new Map(
      conversation.holders.flatMap((session) => {
        const known = costs.get(session.taskId) ?? null;
        return known === null
          ? []
          : [[session.sessionId, { session, ...known }]];
      }),
    );
    return this.rule
      .gapsOf(
        [...holders.values()].map(({ session, countedSince }) =>
          this.heard(session, { heard, countedSince }),
        ),
        { untold, unread, readAt, lastToldAt, holds },
      )
      .flatMap((gap) => {
        const holder = holders.get(gap.sessionId) ?? null;
        return holder === null
          ? []
          : [
              {
                ...gap,
                conversationId,
                conversationFile,
                owner: holder.owner,
                taskId: holder.session.taskId,
                agent,
              },
            ];
      });
  }

  private heard(
    {
      sessionId,
      conversationId,
      startedAt,
      lastActiveAt,
    }: SessionConversationPlace,
    {
      heard: { replies, counted, open },
      countedSince,
    }: { heard: HeardReplies; countedSince: Date },
  ): HeardSession {
    const key = keyOf(sessionId, conversationId);
    const reply = replies.get(key) ?? null;
    return {
      sessionId,
      startedAt,
      lastActiveAt,
      lastReplyAt: reply?.lastReplyAt ?? "unknown",
      lastEndAt: reply?.lastEndAt ?? null,
      counted: counted.has(sessionId),
      countedSince,
      gap: open.get(key) ?? null,
    };
  }

  private async openAmong(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, KnownGap>> {
    const rows = await readList(sessionIds, (asked) =>
      this.db
        .selectFrom("cost_gap")
        .select([
          "session_id",
          "conversation_id",
          "from_at",
          "to_at",
          "agent_version",
        ])
        .where("session_id", "in", asked)
        .execute(),
    );
    return new Map(
      rows.map((row) => [
        keyOf(row.session_id, row.conversation_id),
        { from: row.from_at, to: row.to_at, agentVersion: row.agent_version },
      ]),
    );
  }

  private async countedAmong(
    sessionIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const rows = await readList(sessionIds, (asked) =>
      this.db
        .selectFrom("cost_entry")
        .select("session_id")
        .distinct()
        .where("session_id", "in", asked)
        .execute(),
    );
    return new Set(rows.map(({ session_id }) => session_id));
  }
}
