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
  private printed: string | null = "codex-cli 0.154.0";
  private answersOnceTold: Promise<void> = Promise.resolve();

  public closesWith(sessionId: string, message: string): void {
    this.messages.set(sessionId, message);
  }

  public answersVersion(printed: string | null): void {
    this.printed = printed;
  }

  public answersAfter(told: Promise<void>): void {
    this.answersOnceTold = told;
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

  public stamp(executable: string): Promise<string | null> {
    return Promise.resolve(`${executable}:${String(this.printed)}`);
  }

  public async printedVersion(): Promise<string | null> {
    await this.answersOnceTold;
    return this.printed;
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
