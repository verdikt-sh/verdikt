import { FAKE_FOLDER_KNOWN } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import type { CodexPort } from "@repo/core/modules/codex/adapters/codex/codex.port";

export class FakeCodexAdapter implements CodexPort {
  private printed: string | null = "codex-cli 0.154.0";
  private answersOnceTold: Promise<void> = Promise.resolve();
  private trustedAs: readonly string[] | null = null;

  public answersVersion(printed: string | null): void {
    this.printed = printed;
  }

  public answersAfter(told: Promise<void>): void {
    this.answersOnceTold = told;
  }

  public trusts(folders: readonly string[]): void {
    this.trustedAs = folders;
  }

  public stamp(executable: string): Promise<string | null> {
    return Promise.resolve(`${executable}:${String(this.printed)}`);
  }

  public async printedVersion(): Promise<string | null> {
    await this.answersOnceTold;
    return this.printed;
  }

  public foldersTrustedAs(folder: string): Promise<readonly string[]> {
    return Promise.resolve(this.trustedAs ?? [folder, FAKE_FOLDER_KNOWN]);
  }
}
