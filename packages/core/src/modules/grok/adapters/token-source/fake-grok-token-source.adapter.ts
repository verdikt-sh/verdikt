import type { TokenReading } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { GrokTokenSourcePort } from "@repo/core/modules/grok/adapters/token-source/grok-token-source.port";

export class FakeGrokTokenSourceAdapter implements GrokTokenSourcePort {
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
