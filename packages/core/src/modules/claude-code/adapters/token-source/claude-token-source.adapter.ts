import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import { fileLinesFrom } from "@repo/core/libs/fs/file-lines";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import type {
  MissingConversation,
  ReplyTokens,
  TokenReading,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { TOKEN_SOURCE_LINES_AT_ONCE } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  claudeLineTimeOf,
  claudeTokenLineOf,
} from "@repo/core/modules/claude-code/adapters/token-source/claude-token-line.mapper";
import type { ClaudeTokenSourcePort } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.port";
import {
  type ClaudeCursor,
  claudeCursorJson,
  FROM_THE_START,
} from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.schema";
import {
  awaitedBy,
  toldAfter,
  type ToldSoFar,
  unreadOf,
} from "@repo/core/modules/claude-code/adapters/token-source/claude-told.mapper";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const SUBAGENTS_FOLDER = "subagents";
const CONVERSATION_ENDING = ".jsonl";
const TOKEN_FILE = /^(?:agent-(?<id>.+)\.jsonl|calls\.jsonl\.record)$/u;
const HISTORY_OFF = "CLAUDE_CODE_SKIP_PROMPT_HISTORY";

interface TokenFile {
  path: string;
  subagent: string | null;
  isCalls: boolean;
}

interface Portion {
  replies: ReplyTokens[];
  told: ToldSoFar;
  linesLeft: number;
}

async function sizeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if (isNotThere(error)) {
      return null;
    }
    throw error;
  }
}

function positionOf(cursor: string | null): ClaudeCursor {
  if (cursor === null) {
    return FROM_THE_START;
  }
  try {
    return claudeCursorJson.parse(cursor);
  } catch (error) {
    if (
      error instanceof VersionedJsonException ||
      error instanceof VersionedJsonFromNewerVersionException
    ) {
      return FROM_THE_START;
    }
    throw error;
  }
}

export class ClaudeTokenSourceAdapter implements ClaudeTokenSourcePort {
  public constructor(
    private readonly shell: Pick<
      ShellEnvironmentService,
      "agentEnvironment" | "whenUsable"
    >,
  ) {}

  public conversationFilesOf(): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(new Map());
  }

  public async *readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncGenerator<TokenReading> {
    if ((await sizeOf(conversationFile)) === null) {
      yield {
        replies: [],
        unread: null,
        missing: await this.whyMissing(),
        lastToldAt: null,
        cursor,
        more: false,
      };
      return;
    }
    yield* this.readingsFrom(conversationFile, positionOf(cursor));
  }

  private async *readingsFrom(
    conversationFile: string,
    { offsets, ...told }: ClaudeCursor,
  ): AsyncGenerator<TokenReading> {
    const ends = new Map(Object.entries(offsets));
    let portion: Portion = {
      replies: [],
      told,
      linesLeft: TOKEN_SOURCE_LINES_AT_ONCE,
    };
    const reading = (more: boolean): TokenReading => {
      const { lastToldAt } = portion.told;
      return {
        replies: portion.replies,
        unread: unreadOf(portion.told),
        missing: null,
        lastToldAt: lastToldAt === null ? null : new Date(lastToldAt),
        cursor: claudeCursorJson.stringify({
          offsets: Object.fromEntries(ends),
          ...portion.told,
        }),
        more,
      };
    };
    for (const file of await this.filesOf(conversationFile)) {
      const name = relative(dirname(conversationFile), file.path);
      const known = ends.get(name) ?? 0;
      const size = (await sizeOf(file.path)) ?? known;
      const isShorter = size < known;
      if (isShorter && !file.isCalls) {
        const { unread, lastToldAt } = portion.told;
        yield* this.readingsFrom(conversationFile, {
          ...FROM_THE_START,
          unread,
          lastToldAt,
        });
        return;
      }
      let end = isShorter ? 0 : known;
      let atEnd = end === size;
      const subagentSince = atEnd ? null : await this.subagentSince(file);
      while (!atEnd) {
        const lines = await fileLinesFrom(file.path, {
          offset: end,
          maxLines: portion.linesLeft,
        });
        for (const { text } of lines) {
          const line = claudeTokenLineOf(text, {
            subagent: file.subagent,
            awaited: awaitedBy(portion.told),
          });
          if (line !== null) {
            const { told: toldNow, replies } = toldAfter(line, portion.told);
            portion.replies.push(
              ...replies.map((reply) => ({ ...reply, subagentSince })),
            );
            portion.told = toldNow;
          }
        }
        end = lines.at(-1)?.end ?? end;
        ends.set(name, end);
        portion.linesLeft -= lines.length;
        atEnd = portion.linesLeft > 0;
        if (!atEnd) {
          yield reading(true);
          portion = {
            replies: [],
            told: portion.told,
            linesLeft: TOKEN_SOURCE_LINES_AT_ONCE,
          };
        }
      }
    }
    yield reading(false);
  }

  private async subagentSince({
    path,
    subagent,
  }: TokenFile): Promise<Date | null> {
    if (subagent === null) {
      return null;
    }
    const [first] = await fileLinesFrom(path, { offset: 0, maxLines: 1 });
    return first === undefined ? null : claudeLineTimeOf(first.text);
  }

  private async whyMissing(): Promise<MissingConversation> {
    await this.shell.whenUsable();
    const isOff = (this.shell.agentEnvironment({})[HISTORY_OFF] ?? "") !== "";
    return isOff ? "history-off" : "file-gone";
  }

  private async filesOf(conversationFile: string): Promise<TokenFile[]> {
    const folder = join(
      dirname(conversationFile),
      basename(conversationFile, CONVERSATION_ENDING),
      SUBAGENTS_FOLDER,
    );
    return [
      { path: conversationFile, subagent: null, isCalls: false },
      ...(await this.filesIn(folder)),
    ];
  }

  private async filesIn(folder: string): Promise<TokenFile[]> {
    try {
      const names = await readdir(folder, { recursive: true });
      return names.toSorted().flatMap((name) => {
        const told = TOKEN_FILE.exec(basename(name));
        const subagent = told?.groups?.id ?? null;
        return told === null
          ? []
          : [
              {
                path: join(folder, name),
                subagent,
                isCalls: subagent === null,
              },
            ];
      });
    } catch (error) {
      if (isNotThere(error)) {
        return [];
      }
      throw error;
    }
  }
}
