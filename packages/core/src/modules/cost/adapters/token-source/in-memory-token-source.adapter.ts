import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  TOKEN_SOURCE_LINES_AT_ONCE,
  type TokenSourcePort,
} from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import type {
  ReplyTokens,
  TokenReading,
} from "@repo/core/modules/cost/domain/token-reading/token-reading.types";
import { z } from "zod";

const cursorJson = versionedJson(z.number().int().nonnegative());

function lastOf(replies: readonly ReplyTokens[]): Date | null {
  return replies.length === 0
    ? null
    : new Date(Math.max(...replies.map(({ at }) => at.getTime())));
}

export class InMemoryTokenSourceAdapter implements TokenSourcePort {
  readonly #lines = new Map<string, readonly ReplyTokens[]>();

  public conversationFilesOf(): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(new Map());
  }

  public async *readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncGenerator<TokenReading> {
    const lines = await Promise.resolve(
      this.#lines.get(conversationFile) ?? null,
    );
    if (lines === null) {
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
    let start = cursor === null ? 0 : cursorJson.parse(cursor);
    let more = true;
    while (more) {
      const replies = lines.slice(start, start + TOKEN_SOURCE_LINES_AT_ONCE);
      start += replies.length;
      more = replies.length === TOKEN_SOURCE_LINES_AT_ONCE;
      yield {
        replies,
        unread: null,
        missing: null,
        lastToldAt: lastOf(lines.slice(0, start)),
        cursor: cursorJson.stringify(start),
        more,
      };
    }
  }

  public write(conversationFile: string, ...lines: ReplyTokens[]): void {
    this.#lines.set(conversationFile, [
      ...(this.#lines.get(conversationFile) ?? []),
      ...lines,
    ]);
  }
}
