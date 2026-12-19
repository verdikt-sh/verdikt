import type {
  McpCallback,
  McpRedirect,
  McpRedirectPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";

export const FAKE_REDIRECT_URL = "http://127.0.0.1:1/callback";

export class FakeMcpRedirectAdapter implements McpRedirectPort {
  private readonly waiting = new Map<
    string,
    (callback: McpCallback | null) => void
  >();

  public async open(state: string): Promise<McpRedirect> {
    const callback = Promise.withResolvers<McpCallback | null>();
    this.waiting.set(state, callback.resolve);
    return {
      url: FAKE_REDIRECT_URL,
      callback: callback.promise,
      close: () => this.answer(state, null),
    };
  }

  public answer(state: string, callback: McpCallback | null): void {
    this.waiting.get(state)?.(callback);
    this.waiting.delete(state);
  }

  public states(): string[] {
    return [...this.waiting.keys()];
  }
}
