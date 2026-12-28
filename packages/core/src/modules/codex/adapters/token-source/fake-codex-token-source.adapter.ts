import type { TokenReading } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { CodexTokenSourcePort } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.port";

export class FakeCodexTokenSourceAdapter implements CodexTokenSourcePort {
  public conversationFilesOf(): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(new Map());
  }

  public async *readings(
    _file: string,
    cursor: string | null,
  ): AsyncGenerator<TokenReading> {
    yield await Promise.resolve({
      replies: [],
      unread: null,
      missing: "file-gone",
      lastToldAt: null,
      cursor,
      more: false,
    });
  }
}
