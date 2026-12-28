import { homedir } from "node:os";
import { join, relative } from "node:path";

import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import type {
  TokenReading,
  UnlocatedSession,
  UnreadReplies,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { TOKEN_SOURCE_LINES_AT_ONCE } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  CodexRolloutClient,
  type RolloutMeta,
  type StoredRollout,
} from "@repo/core/modules/codex/adapters/token-source/codex-rollout.client";
import {
  type ConversationRollout,
  CodexRolloutMapper,
  type Portion,
  RECORD_MARK,
  widened,
} from "@repo/core/modules/codex/adapters/token-source/codex-rollout.mapper";
import type { CodexTokenSourcePort } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.port";
import {
  type CodexCursor,
  codexCursorJson,
  type CodexUntold,
} from "@repo/core/modules/codex/adapters/token-source/codex-token-source.schema";
import { CODEX_SESSION_MARK } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const CODEX_FOLDER = ".codex";
const SESSIONS_FOLDER = "sessions";
const DAY_MS = 24 * 60 * 60 * 1000;
const DEVELOPER_MARK = '"developer"';
const SESSION_MARK = new RegExp(`${CODEX_SESSION_MARK}(?<id>[\\w-]+)`, "gu");
const LINES_BEFORE_THE_FIRST_REPLY = 100;
function positionOf(cursor: string | null): CodexCursor {
  const fromTheStart = { rollouts: {}, unread: null, lastToldAt: null };
  if (cursor === null) {
    return fromTheStart;
  }
  try {
    return codexCursorJson.parse(cursor);
  } catch (error) {
    if (
      error instanceof VersionedJsonException ||
      error instanceof VersionedJsonFromNewerVersionException
    ) {
      return fromTheStart;
    }
    throw error;
  }
}

function dateOf(at: string | null): Date | null {
  return at === null ? null : new Date(at);
}

function unreadOf(untold: CodexUntold | null): UnreadReplies | null {
  return untold === null
    ? null
    : {
        from: dateOf(untold.from),
        to: dateOf(untold.to),
        agentVersion: untold.agentVersion,
      };
}

export class CodexTokenSourceAdapter implements CodexTokenSourcePort {
  private readonly rollouts = new CodexRolloutClient();
  private readonly mapper = new CodexRolloutMapper();

  public constructor(
    private readonly shell: Pick<
      ShellEnvironmentService,
      "agentEnvironment" | "whenUsable"
    >,
  ) {}

  public async conversationFilesOf(
    sessions: readonly UnlocatedSession[],
  ): Promise<ReadonlyMap<string, string>> {
    await this.shell.whenUsable();
    const folder = this.sessionsFolder();
    const near = new Set<string>();
    for (const { startedAt } of sessions) {
      const start = startedAt.getTime();
      const rollouts = await this.rollouts.between(folder, {
        from: new Date(start - DAY_MS),
        to: new Date(start + DAY_MS),
      });
      for (const rollout of rollouts) {
        near.add(rollout);
      }
    }
    const wanted = new Set(sessions.map(({ sessionId }) => sessionId));
    const files = new Map<string, string>();
    const twice = new Set<string>();
    for (const rollout of near) {
      const sessionId = await this.sessionMarkedIn(rollout, wanted);
      if (sessionId !== null) {
        if (files.has(sessionId)) {
          twice.add(sessionId);
        }
        files.set(sessionId, rollout);
      }
    }
    return new Map(
      sessions.flatMap(({ sessionId }) => {
        const file = files.get(sessionId) ?? null;
        return file === null || twice.has(sessionId) ? [] : [[sessionId, file]];
      }),
    );
  }

  public async *readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncGenerator<TokenReading> {
    const stored = await this.rollouts.stored(conversationFile);
    if (stored === null) {
      yield {
        replies: [],
        unread: null,
        missing: "file-gone",
        lastToldAt: null,
        cursor,
        more: false,
      };
      return;
    }
    const position = positionOf(cursor);
    const states = new Map(Object.entries(position.rollouts));
    let portion: Portion = {
      replies: [],
      unread: position.unread,
      lastToldAt: position.lastToldAt,
      linesLeft: TOKEN_SOURCE_LINES_AT_ONCE,
    };
    const reading = (more: boolean): TokenReading => {
      const { replies, unread, lastToldAt } = portion;
      const pending = [...states.values()].flatMap((state) =>
        state.pending === null ? [] : [state.pending],
      );
      return {
        replies,
        unread: unreadOf(pending.reduce(widened, unread)),
        missing: null,
        lastToldAt: dateOf(lastToldAt),
        cursor: codexCursorJson.stringify({
          rollouts: Object.fromEntries(states),
          unread,
          lastToldAt,
        }),
        more,
      };
    };
    for (const rollout of await this.rolloutsOf(conversationFile, stored)) {
      const state = this.mapper.stateOf(rollout, states);
      states.set(rollout.name, state);
      for await (const line of this.rollouts.linesOf(
        rollout.stored,
        state.end,
      )) {
        this.mapper.readLine(line.text, { rollout, state, portion });
        state.end = line.end;
        portion.linesLeft -= 1;
        if (portion.linesLeft === 0) {
          yield reading(true);
          portion = {
            ...portion,
            replies: [],
            linesLeft: TOKEN_SOURCE_LINES_AT_ONCE,
          };
        }
      }
    }
    yield reading(false);
  }

  private async rolloutsOf(
    conversationFile: string,
    stored: StoredRollout,
  ): Promise<ConversationRollout[]> {
    const folder = this.rollouts.sessionsFolderOf(conversationFile);
    const meta = await this.rollouts.metaOf(stored);
    const root: ConversationRollout = {
      stored,
      name: relative(folder, conversationFile),
      meta,
      subagent: null,
    };
    const from = this.rollouts.dayOf(conversationFile);
    if (meta === null || from === null) {
      return [root];
    }
    const near = await this.rollouts.between(folder, {
      from,
      to: new Date(stored.changedAt.getTime() + DAY_MS),
    });
    const subagents: ConversationRollout[] = [];
    for (const path of near) {
      const other =
        path === conversationFile ? null : await this.rollouts.stored(path);
      const its = other === null ? null : await this.rollouts.metaOf(other);
      if (
        other !== null &&
        its !== null &&
        (its.session_id ?? its.parent_thread_id) === meta.id
      ) {
        subagents.push({
          stored: other,
          name: relative(folder, path),
          meta: its,
          subagent:
            its.id === meta.id
              ? null
              : (its.agent_role ?? its.agent_nickname ?? its.id),
        });
      }
    }
    return [root, ...subagents];
  }

  private async sessionMarkedIn(
    rollout: string,
    wanted: ReadonlySet<string>,
  ): Promise<string | null> {
    const stored = await this.rollouts.stored(rollout);
    if (stored === null) {
      return null;
    }
    let read = 0;
    for await (const { text } of this.rollouts.linesOf(stored, 0)) {
      if (read === 0 && !this.isRoot(this.rollouts.metaIn(text))) {
        return null;
      }
      const marked = text.includes(DEVELOPER_MARK)
        ? [...text.matchAll(SESSION_MARK)]
            .map(({ groups }) => groups?.id ?? "")
            .find((id) => wanted.has(id))
        : undefined;
      read += 1;
      if (marked !== undefined) {
        return marked;
      }
      if (text.includes(RECORD_MARK) || read === LINES_BEFORE_THE_FIRST_REPLY) {
        return null;
      }
    }
    return null;
  }

  private isRoot(meta: RolloutMeta | null): boolean {
    return (
      meta !== null &&
      (meta.parent_thread_id ?? null) === null &&
      (meta.forked_from_id ?? null) === null
    );
  }

  private sessionsFolder(): string {
    const env = this.shell.agentEnvironment({});
    const configured = env.CODEX_HOME ?? "";
    return join(
      configured === ""
        ? join(env.HOME ?? homedir(), CODEX_FOLDER)
        : configured,
      SESSIONS_FOLDER,
    );
  }
}
