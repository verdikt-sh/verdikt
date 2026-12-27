import { Inject, Injectable } from "@nestjs/common";
import {
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  ConversationCopiesPage,
  ReadConversationChunk,
  ServerConversationCopy,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import { READ_CONVERSATION_CHUNK_REFUSALS } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { ServerCallsService } from "@repo/core/modules/server/services/server-calls/server-calls.service";
import { CONVERSATION_COPIES_SESSIONS_MAX } from "@repo/server-contract/conversations.contract";
import { CONVERSATION_READING_FEATURE } from "@repo/server-contract/protocol";

const UNREACHABLE = { ok: false, failure: "unreachable" } as const;

const NOT_OFFERED = { ok: true, value: "not-offered" } as const;

export interface ConversationCopiesOf {
  orgId: string;
  sessionIds: readonly string[];
}

export interface ServerChunkOf {
  orgId: string;
  copyId: string;
  seq: number;
}

@Injectable()
export class ConversationCopiesService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly calls: ServerCallsService,
  ) {}

  public async list({
    orgId,
    sessionIds,
  }: ConversationCopiesOf): Promise<
    readonly ServerConversationCopy[] | "not-offered"
  > {
    const copies: ServerConversationCopy[] = [];
    for (
      let from = 0;
      from < sessionIds.length;
      from += CONVERSATION_COPIES_SESSIONS_MAX
    ) {
      const asked = sessionIds.slice(
        from,
        from + CONVERSATION_COPIES_SESSIONS_MAX,
      );
      let cursor: string | null = null;
      do {
        const page: ConversationCopiesPage | "not-offered" = await this.page(
          { orgId, sessionIds: asked },
          cursor,
        );
        if (page === "not-offered") {
          return page;
        }
        copies.push(...page.copies);
        cursor = page.nextCursor;
      } while (cursor !== null);
    }
    return copies;
  }

  public readChunk({
    orgId,
    ...chunk
  }: ServerChunkOf): Promise<ReadConversationChunk> {
    return this.calls.call({
      orgId,
      send: (session) => this.api.conversationCopies.readChunk(session, chunk),
      refusals: READ_CONVERSATION_CHUNK_REFUSALS,
    });
  }

  private page(
    { orgId, sessionIds }: ConversationCopiesOf,
    cursor: string | null,
  ): Promise<ConversationCopiesPage | "not-offered"> {
    return this.calls.call<ConversationCopiesPage | "not-offered">({
      orgId,
      send: async (session) => {
        const offer = await this.calls.offer(
          orgId,
          CONVERSATION_READING_FEATURE,
        );
        if (offer === "offered") {
          return this.api.conversationCopies.list(session, {
            sessionIds,
            cursor,
          });
        }
        return offer === "not-offered" ? NOT_OFFERED : UNREACHABLE;
      },
      refusals: {},
    });
  }
}
