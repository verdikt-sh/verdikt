import type {
  CodexCliPort,
  CodexHook,
  CodexHookTrust,
  CodexPrinted,
  CodexPrintRequest,
  CodexSettings,
  CodexListedModel,
  CodexSkill,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";

export const FAKE_CODEX_MODELS: readonly CodexListedModel[] = [
  {
    slug: "gpt-5.5",
    displayName: "GPT-5.5",
    description: "Frontier model for complex coding.",
    efforts: ["low", "medium", "high", "xhigh", "ultra"],
    tiers: ["priority"],
    defaultTier: null,
  },
];

export const FAKE_FOLDER_KNOWN = "/fake/known";

export class FakeCodexCliAdapter implements CodexCliPort {
  public readonly asked: string[] = [];
  public models: readonly CodexListedModel[] | null = FAKE_CODEX_MODELS;
  public signedIn: boolean | null = true;
  public trust: Promise<"given" | "refused"> = Promise.resolve("given");
  public settings: CodexSettings | null = {
    instructions: null,
    model: null,
    serviceTier: null,
    sandboxMode: null,
    permissionProfile: null,
    writableRoots: [],
    networkAccess: false,
    ownServer: false,
    credentialStore: null,
    shellEnvironment: { narrows: false, path: null, includeOnly: [] },
    foldersKnown: [FAKE_FOLDER_KNOWN],
  };
  public answers: CodexPrinted[] = [];
  public readonly prints: CodexPrintRequest[] = [];
  public skills: readonly CodexSkill[] | null = [];

  public listedModels(
    _executable: string,
  ): Promise<readonly CodexListedModel[] | null> {
    this.asked.push("models");
    return Promise.resolve(this.models);
  }

  public isSignedIn(_executable: string): Promise<boolean | null> {
    this.asked.push("sign-in");
    return Promise.resolve(this.signedIn);
  }

  public listedSkills(
    _executable: string,
    folder: string,
  ): Promise<readonly CodexSkill[] | null> {
    this.asked.push(`skills ${folder}`);
    return Promise.resolve(this.skills);
  }

  public ownSettings(_executable: string): Promise<CodexSettings | null> {
    this.asked.push("settings");
    return Promise.resolve(this.settings);
  }

  public printed(
    _executable: string,
    request: CodexPrintRequest,
  ): Promise<CodexPrinted> {
    this.prints.push(request);
    return Promise.resolve(this.answers.shift() ?? { kind: "refused" });
  }

  public async trustOf(
    _executable: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null> {
    this.asked.push("trust");
    return (await this.trust) === "refused"
      ? null
      : hooks.map(({ event }) => ({
          key: `/<session-flags>/config.toml:${event}:0:0`,
          hash: `sha256:${event}`,
        }));
  }
}
