import { FAKE_FOLDER_KNOWN } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import type {
  CodexPort,
  CodexTrustPlaces,
} from "@repo/core/modules/codex/adapters/codex/codex.port";

export class FakeCodexAdapter implements CodexPort {
  private printed: string | null = "codex-cli 0.154.0";
  private answersOnceTold: Promise<void> = Promise.resolve();
  private trustedAs: CodexTrustPlaces | null = null;
  public hasLeftovers = false;
  public ranOnce: readonly string[] = [];

  public answersVersion(printed: string | null): void {
    this.printed = printed;
  }

  public answersAfter(told: Promise<void>): void {
    this.answersOnceTold = told;
  }

  public trusts(places: CodexTrustPlaces): void {
    this.trustedAs = places;
  }

  public stamp(executable: string): Promise<string | null> {
    return Promise.resolve(`${executable}:${String(this.printed)}`);
  }

  public async printedVersion(): Promise<string | null> {
    await this.answersOnceTold;
    return this.printed;
  }

  public foldersTrustedAs(folder: string): Promise<CodexTrustPlaces> {
    return Promise.resolve(
      this.trustedAs ?? {
        folders: [folder, FAKE_FOLDER_KNOWN],
        mainFolder: folder,
      },
    );
  }

  public ranWithNobodyThere(conversationId: string): Promise<boolean> {
    return Promise.resolve(this.ranOnce.includes(conversationId));
  }

  public discardLeftovers(): Promise<void> {
    this.hasLeftovers = false;
    return Promise.resolve();
  }
}
