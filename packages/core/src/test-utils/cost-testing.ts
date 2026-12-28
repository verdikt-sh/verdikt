import type { INestApplicationContext } from "@nestjs/common";
import type {
  AgentTokenSource,
  ReplyTokens,
  TokenReading,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { ClaudeTokenSourceAdapter } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.adapter";
import { CLAUDE_TOKEN_SOURCE } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.port";
import { InMemoryClaudeTokenSourceAdapter } from "@repo/core/modules/claude-code/adapters/token-source/in-memory-claude-token-source.adapter";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import type { CostGap } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type { CostPlace } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import type { AgentName } from "@repo/core/modules/session/session.service";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { vi } from "vitest";

const COPIED_ROWS = 500;
const EVENTS_WRITTEN_MS = 10_000;
const NANOS_PER_USD = 1_000_000_000;
const REPLIED = new Date("2026-12-24T09:00:05.000Z");

interface CostSessionInput {
  id: string;
  taskId: string;
  conversationId: string;
  conversationFile: string | null;
  startedAt: Date;
  agent?: AgentName;
  stepIndex?: number | null;
}

export function fakeLogging(): {
  logger: FakeLoggerAdapter;
  logging: LoggingService;
} {
  const logger = new FakeLoggerAdapter();
  return { logger, logging: new LoggingService(logger) };
}

export interface HeardEventInput {
  id: string;
  conversationId: string;
  event: string;
  at: Date;
  file?: string;
}

interface ReadInput {
  file: string;
  cursor?: string | null | undefined;
}

export function claudeTokenSource(
  env: Record<string, string> = {},
): ClaudeTokenSourceAdapter {
  return new ClaudeTokenSourceAdapter({
    whenUsable: () => Promise.resolve(),
    agentEnvironment: (extra) => ({ ...env, ...extra }),
  });
}

export function readsClaudeFrom(
  source: AgentTokenSource = claudeTokenSource(),
): {
  provide: symbol;
  useValue: AgentTokenSource;
} {
  return { provide: CLAUDE_TOKEN_SOURCE, useValue: source };
}

export function inMemoryTokenSource(): InMemoryClaudeTokenSourceAdapter {
  return new InMemoryClaudeTokenSourceAdapter();
}

export async function readingsOf(
  source: AgentTokenSource,
  { file, cursor = null }: ReadInput,
): Promise<TokenReading[]> {
  const readings: TokenReading[] = [];
  for await (const reading of source.readings(file, cursor)) {
    readings.push(reading);
  }
  return readings;
}

export async function readAll(
  source: AgentTokenSource,
  input: ReadInput,
): Promise<TokenReading> {
  const readings = await readingsOf(source, input);
  const last = readings.at(-1);
  if (last === undefined) {
    throw new Error("a token source gives one reading at least");
  }
  return { ...last, replies: readings.flatMap(({ replies }) => replies) };
}

function sessionRows(module: INestApplicationContext): SessionRepositoryPort {
  return module.get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY, {
    strict: false,
  });
}

export async function startCostSession(
  module: INestApplicationContext,
  {
    id,
    taskId,
    conversationId,
    conversationFile,
    startedAt,
    agent = "claude",
    stepIndex = null,
  }: CostSessionInput,
): Promise<void> {
  const session = SessionAggregate.create({
    id,
    taskId,
    conversationId,
    prompt: "Fix the login",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    at: startedAt,
  });
  session.start(startedAt);
  if (conversationFile !== null) {
    session.locate(conversationFile, startedAt);
  }
  await sessionRows(module).save(session);
  await module
    .get<symbol, SessionDb>(SESSION_DB, { strict: false })
    .updateTable("session")
    .set({ agent, step_index: stepIndex })
    .where("id", "=", id)
    .execute();
}

export function hearsSession(
  module: INestApplicationContext,
  { id, conversationId, event, at, file }: HeardEventInput,
): void {
  module.get(SessionEventLogService, { strict: false }).record({
    sessionId: id,
    conversationId,
    n: 1,
    event,
    status: "idle",
    body: file === undefined ? null : { transcript_path: file },
    bytes: null,
    at,
  });
}

export async function sessionEventsWritten(
  module: INestApplicationContext,
  count: number,
): Promise<void> {
  const db = module.get<symbol, SessionDb>(SESSION_DB, { strict: false });
  await vi.waitFor(async () => {
    const written = await db.selectFrom("session_event").select("id").execute();
    if (written.length < count) {
      throw new Error("some session events are still to write");
    }
  }, EVENTS_WRITTEN_MS);
}

export async function forgetSessionEvents(
  module: INestApplicationContext,
): Promise<void> {
  await module
    .get(SessionEventLogService, { strict: false })
    .beforeApplicationShutdown();
  await module
    .get<symbol, SessionDb>(SESSION_DB, { strict: false })
    .deleteFrom("session_event")
    .execute();
}

export async function moveCostSession(
  module: INestApplicationContext,
  {
    id,
    conversationId,
    conversationFile = null,
    at,
  }: {
    id: string;
    conversationId: string;
    conversationFile?: string | null;
    at: Date;
  },
): Promise<void> {
  const session = await sessionRows(module).getById(id);
  session?.converse(conversationId, at);
  if (conversationFile !== null) {
    session?.locate(conversationFile, at);
  }
  await sessionRows(module).save(session ?? []);
}

export async function workCostSession(
  module: INestApplicationContext,
  { id, at }: { id: string; at: Date },
): Promise<void> {
  const session = await sessionRows(module).getById(id);
  session?.active(at);
  await sessionRows(module).save(session ?? []);
}

export async function titleCostSession(
  module: INestApplicationContext,
  { id, title }: { id: string; title: string },
): Promise<void> {
  await module
    .get<symbol, SessionDb>(SESSION_DB, { strict: false })
    .updateTable("session")
    .set({ title })
    .where("id", "=", id)
    .execute();
}

export async function giveTaskTo(
  module: INestApplicationContext,
  { taskId, orgId, owner }: { taskId: string; orgId: string; owner: string },
): Promise<void> {
  await module
    .get<symbol, TaskDb>(TASK_DB, { strict: false })
    .updateTable("task")
    .set({ org_id: orgId, owner })
    .where("id", "=", taskId)
    .execute();
}

export async function copyTask(
  module: INestApplicationContext,
  { taskId, copies }: { taskId: string; copies: readonly string[] },
): Promise<void> {
  const db = module.get<symbol, TaskDb>(TASK_DB, { strict: false });
  const task = await db
    .selectFrom("task")
    .selectAll()
    .where("id", "=", taskId)
    .executeTakeFirstOrThrow();
  for (let start = 0; start < copies.length; start += COPIED_ROWS) {
    await db
      .insertInto("task")
      .values(
        copies
          .slice(start, start + COPIED_ROWS)
          .map((id) => ({ ...task, id, title: `Task ${id}` })),
      )
      .execute();
  }
}

export function replyTokens(given: Partial<ReplyTokens> = {}): ReplyTokens {
  return {
    id: "claude:msg_1",
    at: REPLIED,
    model: "claude-opus-5-6",
    tokens: {
      input: 1000,
      cacheRead: 0,
      cacheWriteShort: 0,
      cacheWriteLong: 0,
      output: 100,
    },
    promptTokens: 1000,
    webSearches: 0,
    speed: "standard",
    region: null,
    subagent: null,
    subagentSince: null,
    skill: null,
    ...given,
  };
}

export function costPlace(given: Partial<CostPlace> = {}): CostPlace {
  return {
    owner: { orgId: "personal", memberId: "me" },
    taskId: "task",
    sessionId: "session",
    step: null,
    skill: null,
    agent: "claude",
    model: "claude-opus-5-6",
    ...given,
  };
}

export interface KnownCostInput {
  id: string;
  usd: number | null;
  at?: Date;
  place?: Partial<CostPlace>;
}

function costRows(module: INestApplicationContext): CostEntryRepositoryPort {
  return module.get<symbol, CostEntryRepositoryPort>(COST_ENTRY_REPOSITORY, {
    strict: false,
  });
}

export async function saveCosts(
  module: INestApplicationContext,
  costs: readonly KnownCostInput[],
): Promise<void> {
  await costRows(module).save(
    costs.map(({ id, usd, at = REPLIED, place = {} }) => {
      const entry = CostEntryAggregate.record({
        place: costPlace(place),
        reply: replyTokens({ id: `claude:${id}`, at }),
      });
      entry.priced(usd === null ? null : Math.round(usd * NANOS_PER_USD));
      return entry;
    }),
  );
}

export async function openCostGap(
  module: INestApplicationContext,
  gap: Partial<CostGap> & Pick<CostGap, "reason" | "sessionId" | "taskId">,
): Promise<void> {
  const { owner, agent } = costPlace();
  await costRows(module).settle({
    at: REPLIED,
    read: [],
    spaces: [],
    closed: [],
    gaps: [
      {
        owner,
        agent,
        agentVersion: null,
        conversationId: `conversation of ${gap.sessionId}`,
        conversationFile: null,
        missing: "all",
        from: REPLIED,
        to: REPLIED,
        ...gap,
      },
    ],
  });
}

export function claudeReplied(
  module: INestApplicationContext,
  { file, reply }: { file: string; reply: ReplyTokens },
): void {
  module
    .get<symbol, InMemoryClaudeTokenSourceAdapter>(CLAUDE_TOKEN_SOURCE, {
      strict: false,
    })
    .write(file, reply);
}

export function claudeReplyLine(reply: ReplyTokens): string {
  const { tokens } = reply;
  return `${JSON.stringify({
    type: "assistant",
    timestamp: reply.at.toISOString(),
    attributionAgent: reply.subagent,
    attributionSkill: reply.skill,
    message: {
      id: reply.id.replace("claude:", ""),
      model: reply.model,
      content: [],
      usage: {
        input_tokens: tokens.input,
        output_tokens: tokens.output,
        cache_read_input_tokens: tokens.cacheRead,
        cache_creation_input_tokens:
          tokens.cacheWriteShort + tokens.cacheWriteLong,
        cache_creation: {
          ephemeral_5m_input_tokens: tokens.cacheWriteShort,
          ephemeral_1h_input_tokens: tokens.cacheWriteLong,
        },
        server_tool_use: { web_search_requests: reply.webSearches },
        speed: reply.speed,
        inference_geo: reply.region,
      },
    },
  })}\n`;
}
