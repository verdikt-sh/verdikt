import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type SessionConversationPlace,
  SessionService,
} from "@repo/core/modules/session/session.service";

type FiledSession = Pick<
  SessionConversationPlace,
  "conversationFile" | "sessionId"
>;

@Injectable()
export class ConversationFileService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly agents: AgentProviderService,
    private readonly sessions: SessionService,
    @Inject(COST_DB) private readonly db: CostDb,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "cost" });
  }

  public async known<T extends FiledSession>(
    sessions: readonly T[],
  ): Promise<T[]> {
    const rows = await readList(
      sessions
        .filter(({ conversationFile }) => conversationFile === null)
        .map(({ sessionId }) => sessionId),
      (asked) =>
        this.db
          .selectFrom("cost_conversation_file")
          .selectAll()
          .where("session_id", "in", asked)
          .execute(),
    );
    return this.filed(
      sessions,
      new Map(rows.map((row) => [row.session_id, row.conversation_file])),
    );
  }

  public async located(
    places: readonly SessionConversationPlace[],
  ): Promise<SessionConversationPlace[]> {
    const known = await this.known(places);
    const files = new Map<string, string>();
    const unlocated = Map.groupBy(
      known.filter(({ conversationFile }) => conversationFile === null),
      ({ agent }) => agent,
    );
    for (const [agent, sessions] of unlocated) {
      for (const [sessionId, file] of await this.search(agent, sessions)) {
        files.set(sessionId, file);
      }
    }
    await this.keep(files);
    return this.filed(known, files);
  }

  private async keep(files: ReadonlyMap<string, string>): Promise<void> {
    if (files.size === 0) {
      return;
    }
    await this.db
      .insertInto("cost_conversation_file")
      .values(
        [...files].map(([sessionId, file]) => ({
          session_id: sessionId,
          conversation_file: file,
        })),
      )
      .onConflict((conflict) =>
        conflict.column("session_id").doUpdateSet((update) => ({
          conversation_file: update.ref("excluded.conversation_file"),
        })),
      )
      .execute();
  }

  private async search(
    agent: SessionConversationPlace["agent"],
    sessions: readonly SessionConversationPlace[],
  ): Promise<ReadonlyMap<string, string>> {
    try {
      const tokens = this.agents.costOf(agent)?.tokens ?? null;
      return tokens === null
        ? new Map()
        : await tokens.conversationFilesOf(
            sessions,
            await this.sessions.conversationHistory().foldersOf(agent),
          );
    } catch (error) {
      this.logger.warn("the conversation files of an agent were not found", {
        agent,
        err: error,
      });
      return new Map();
    }
  }

  private filed<T extends FiledSession>(
    sessions: readonly T[],
    files: ReadonlyMap<string, string>,
  ): T[] {
    return sessions.map((session) => ({
      ...session,
      conversationFile:
        session.conversationFile ?? files.get(session.sessionId) ?? null,
    }));
  }
}
