import type {
  CodexFiles,
  CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";

const FAKE_FOLDER = "/fake/codex";

export class FakeCodexAdapter implements CodexPort {
  public readonly label = "Codex";

  private readonly schemas = new Map<string, string>();
  private readonly messages = new Map<string, string>();
  private discardFails = false;

  public closesWith(sessionId: string, message: string): void {
    this.messages.set(sessionId, message);
  }

  public failsToDiscard(): void {
    this.discardFails = true;
  }

  public schemaOf(sessionId: string): string | null {
    return this.schemas.get(sessionId) ?? null;
  }

  public keeps(sessionId: string): boolean {
    return this.schemas.has(sessionId) || this.messages.has(sessionId);
  }

  public writeSchema(sessionId: string, schema: string): Promise<CodexFiles> {
    this.schemas.set(sessionId, schema);
    return Promise.resolve({
      schemaFile: `${FAKE_FOLDER}/${sessionId}.schema.json`,
      messageFile: `${FAKE_FOLDER}/${sessionId}.message.json`,
    });
  }

  public closingMessage(sessionId: string): Promise<string | null> {
    return Promise.resolve(this.messages.get(sessionId) ?? null);
  }

  public discard(sessionId: string): Promise<void> {
    if (this.discardFails) {
      return Promise.reject(new Error("the files could not be removed"));
    }
    this.schemas.delete(sessionId);
    this.messages.delete(sessionId);
    return Promise.resolve();
  }

  public discardLeftovers(): Promise<void> {
    this.schemas.clear();
    this.messages.clear();
    return Promise.resolve();
  }
}
