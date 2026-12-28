import { access, readFile } from "node:fs/promises";

import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import type {
  TokenReading,
  UnlocatedSession,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { TOKEN_SOURCE_LINES_AT_ONCE } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { GrokTokenSourcePort } from "@repo/core/modules/grok/adapters/token-source/grok-token-source.port";
import {
  type GrokCursor,
  grokCursorJson,
} from "@repo/core/modules/grok/adapters/token-source/grok-token-source.schema";
import {
  type GrokUsage,
  repliesOf,
  usageIn,
} from "@repo/core/modules/grok/adapters/token-source/grok-usage.mapper";
import {
  usageFileBeside,
  usageFileOf,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import type { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const FROM_THE_START: GrokCursor = { turns: 0, lastTurnId: null };

function positionOf(cursor: string | null): GrokCursor {
  if (cursor === null) {
    return FROM_THE_START;
  }
  try {
    return grokCursorJson.parse(cursor);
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

function firstNewIn(
  { turns }: GrokUsage,
  { turns: read, lastTurnId }: GrokCursor,
): number {
  return (turns[read - 1]?.turnId ?? null) === lastTurnId ? read : 0;
}

async function isThere(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function textOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotThere(error)) {
      return null;
    }
    throw error;
  }
}

export class GrokTokenSourceAdapter implements GrokTokenSourcePort {
  public constructor(
    private readonly shell: Pick<ShellEnvironmentService, "whenUsable">,
    private readonly home: Pick<GrokHomeService, "path">,
  ) {}

  public async conversationFilesOf(
    sessions: readonly UnlocatedSession[],
  ): Promise<ReadonlyMap<string, string>> {
    await this.shell.whenUsable();
    const home = this.home.path();
    const files = new Map<string, string>();
    for (const { sessionId } of sessions) {
      const file = usageFileOf(home, sessionId);
      if (await isThere(file)) {
        files.set(sessionId, file);
      }
    }
    return files;
  }

  public async *readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncGenerator<TokenReading> {
    const text = await textOf(usageFileBeside(conversationFile));
    if (text === null) {
      yield {
        replies: [],
        unread: null,
        missing: (await isThere(conversationFile)) ? null : "file-gone",
        lastToldAt: null,
        cursor,
        more: false,
      };
      return;
    }
    const usage = usageIn(text);
    const { turns, unread, lastToldAt } = usage;
    let read = firstNewIn(usage, positionOf(cursor));
    let more = true;
    while (more) {
      const next = turns.slice(read, read + TOKEN_SOURCE_LINES_AT_ONCE);
      read += next.length;
      more = read < turns.length;
      yield {
        replies: next.flatMap(repliesOf),
        unread,
        missing: null,
        lastToldAt,
        cursor: grokCursorJson.stringify({
          turns: read,
          lastTurnId: turns[read - 1]?.turnId ?? null,
        }),
        more,
      };
    }
  }
}
