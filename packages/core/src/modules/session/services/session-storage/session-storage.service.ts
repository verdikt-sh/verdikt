import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { uuidV7From } from "@repo/core/libs/ids/uuid-v7";
import {
  DATABASE_READER,
  type DatabaseReader,
} from "@repo/core/modules/database/database.module";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { EVENT_MONTH } from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  SESSION_EVENT_LOG_LIMITS,
  type SessionEventLogLimits,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";
import { sql } from "kysely";

const EVENTS = "session_event";

const DELETED_AT_ONCE = 500;

function eventMonthId(taskId: string | null, month: string): string {
  return `${taskId ?? EVENT_MONTH.withoutTask}:${month}`;
}

interface Span {
  after: string;
  before: string;
}

export interface StoredConversation {
  sessionId: string;
  taskId: string | null;
  title: string | null;
  bytes: number;
  lastActiveAt: number | null;
}

interface Recorded {
  taskId: string | null;
  month: string;
  newest: string;
  events: number;
  characters: number;
  beyond: number;
}

@Injectable()
export class SessionStorageService implements OnModuleInit {
  public constructor(
    @Inject(SESSION_DB) private readonly db: SessionDb,
    @Inject(DATABASE_READER) private readonly reader: DatabaseReader,
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    private readonly storage: DeviceStorageService,
    @Inject(SESSION_EVENT_LOG_LIMITS)
    private readonly limits: SessionEventLogLimits,
  ) {}

  public onModuleInit(): void {
    this.storage.keepsTables("session-events", [EVENTS]);
    this.storage.latestEventsWith({
      sharesBeyondLatest: () => this.sharesBeyondLatest(),
    });
    this.storage.registerListed({
      name: "session-events",
      isSlow: true,
      items: () => this.events(),
      remove: () => this.removal(),
    });
  }

  public async conversations(
    downloaded: ReadonlyMap<string, number>,
  ): Promise<StoredConversation[]> {
    const bytes = new Map(downloaded);
    for (const copy of await this.store.copies()) {
      bytes.set(copy.sessionId, (bytes.get(copy.sessionId) ?? 0) + copy.bytes);
    }
    if (bytes.size === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("session")
      .select(["id", "task_id", "title", "last_active_at"])
      .execute();
    const sessions = new Map(rows.map((row) => [row.id, row]));
    return [...bytes].map(([sessionId, size]) => {
      const session = sessions.get(sessionId);
      return {
        sessionId,
        taskId: session?.task_id ?? null,
        title: session?.title ?? null,
        bytes: size,
        lastActiveAt: session?.last_active_at.getTime() ?? null,
      };
    });
  }

  public dropCopies(sessionIds: readonly string[]): Promise<string[]> {
    return this.store.drop(sessionIds);
  }

  private async events(): Promise<ListedItem[]> {
    const recorded = [...(await this.recorded()).values()];
    const sizes = await this.storage.tableBytes([EVENTS]);
    const whole = recorded.reduce((sum, { characters }) => sum + characters, 0);
    return recorded.map(({ taskId, month, newest, events, characters }) =>
      listedItem({
        id: eventMonthId(taskId, month),
        name: `${String(events)} ${events === 1 ? "event" : "events"} of ${month}`,
        bytes: Math.round(((sizes.get(EVENTS) ?? 0) * characters) / whole),
        taskId,
        writtenAt: Date.parse(newest),
      }),
    );
  }

  private async sharesBeyondLatest(): Promise<Map<string, number>> {
    const oldestKept = await this.db
      .selectFrom("session_event")
      .select("id")
      .orderBy("id", "desc")
      .limit(1)
      .offset(this.limits.kept - 1)
      .executeTakeFirst();
    const recorded =
      oldestKept === undefined
        ? new Map<string, Recorded>()
        : await this.recorded(oldestKept.id);
    return new Map(
      [...recorded].flatMap(([id, { beyond, characters }]) =>
        beyond === 0 ? [] : [[id, beyond / characters]],
      ),
    );
  }

  private async recorded(oldestKept = ""): Promise<Map<string, Recorded>> {
    const tasks = await this.taskOfSessions();
    const recorded = new Map<string, Recorded>();
    await this.reader.readApart(
      this.db
        .selectFrom("session_event")
        .select((eb) => {
          const characters = sql<number>`length(${eb.ref("payload_json")}) + 1`;
          return [
            "session_id",
            sql<string>`substr(${eb.ref("created_at")}, 1, ${EVENT_MONTH.length})`.as(
              "month",
            ),
            sql<string>`max(substr(${eb.ref("created_at")}, 1))`.as("newest"),
            eb.fn.countAll<number>().as("events"),
            eb.fn.sum<number>(characters).as("characters"),
            sql<number>`sum(iif(${eb.ref("id")} < ${oldestKept}, ${characters}, 0))`.as(
              "beyond",
            ),
          ];
        })
        .groupBy(["session_id", "month"])
        .compile(),
      ({ session_id: sessionId, month, newest, ...counted }) => {
        const taskId = tasks.get(sessionId) ?? null;
        const key = eventMonthId(taskId, month);
        const known = recorded.get(key);
        recorded.set(key, {
          taskId,
          month,
          newest:
            known === undefined || known.newest < newest
              ? newest
              : known.newest,
          events: (known?.events ?? 0) + counted.events,
          characters: (known?.characters ?? 0) + counted.characters,
          beyond: (known?.beyond ?? 0) + counted.beyond,
        });
      },
    );
    return recorded;
  }

  private async taskOfSessions(): Promise<Map<string, string>> {
    const rows = await this.db
      .selectFrom("session")
      .select(["id", "task_id"])
      .execute();
    return new Map(rows.map(({ id, task_id: taskId }) => [id, taskId]));
  }

  private removal(): Promise<RemoveOne> {
    return Promise.resolve(async ({ id, taskId }) => {
      const month = id.slice(id.indexOf(":") + 1);
      const from = new Date(`${month}-01T00:00:00.000Z`);
      const to = new Date(from);
      to.setUTCMonth(to.getUTCMonth() + 1);
      let after: string | null = uuidV7From(from);
      while (after !== null) {
        after = await this.removeSome(taskId, {
          after,
          before: uuidV7From(to),
        });
      }
      return true;
    });
  }

  private async removeSome(
    taskId: string | null,
    { after, before }: Span,
  ): Promise<string | null> {
    const sessions = this.db.selectFrom("session").select("id");
    const events = this.db
      .selectFrom("session_event")
      .select("id")
      .where("id", ">", after)
      .where("id", "<", before);
    const rows = await (
      taskId === null
        ? events.where("session_id", "not in", sessions)
        : events.where(
            "session_id",
            "in",
            sessions.where("task_id", "=", taskId),
          )
    )
      .orderBy("id")
      .limit(DELETED_AT_ONCE)
      .execute();
    if (rows.length === 0) {
      return null;
    }
    await this.db
      .deleteFrom("session_event")
      .where(
        "id",
        "in",
        rows.map(({ id }) => id),
      )
      .execute();
    await eventLoopTurn();
    return rows.at(-1)?.id ?? null;
  }
}
