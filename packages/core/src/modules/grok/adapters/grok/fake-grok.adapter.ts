import type {
  GrokConversationAsked,
  GrokFolderAsked,
  GrokConversationPlace,
  GrokHook,
  GrokListedModel,
  GrokPort,
  GrokPrintRequest,
  GrokServersFolder,
  GrokSkill,
} from "@repo/core/modules/grok/adapters/grok/grok.port";

export const FAKE_GROK_MODELS: readonly GrokListedModel[] = [
  {
    id: "grok-4.7",
    name: "Grok 4.7",
    description: "Built for complex coding.",
    efforts: ["low", "medium", "high", "xhigh"],
  },
  { id: "composer-2.5", name: "Composer 2.5", description: null, efforts: [] },
];

export class FakeGrokAdapter implements GrokPort {
  public readonly asked: string[] = [];
  public models: readonly GrokListedModel[] | null = FAKE_GROK_MODELS;
  public signedIn: boolean | null = true;
  public version: string | null = "grok 2.0.25 (d45bc0d81417) [unified]";
  public keptHooks: readonly GrokHook[] | null = null;
  public keepsHooks = true;
  public printAnswer: string | null = null;
  public readonly prints: GrokPrintRequest[] = [];
  public readonly deleted: string[] = [];
  public readonly untrusted = new Set<string>();
  public readonly keptServers = new Map<string, string>();
  public skills: readonly GrokSkill[] | null = [];
  private readonly conversations = new Map<string, readonly string[]>();
  private readonly places = new Map<string, GrokConversationPlace>();

  public heldIn(conversationId: string, place: GrokConversationPlace): void {
    this.places.set(conversationId, place);
  }

  public wrote(conversationId: string, lines: readonly string[]): void {
    this.conversations.set(conversationId, lines);
  }

  public stamp(executable: string): Promise<string | null> {
    return Promise.resolve(`${executable}:${String(this.version)}`);
  }

  public printedVersion(_executable: string): Promise<string | null> {
    return Promise.resolve(this.version);
  }

  public isSignedIn(_executable: string): Promise<boolean | null> {
    return Promise.resolve(this.signedIn);
  }

  public listedModels(
    _executable: string,
  ): Promise<readonly GrokListedModel[] | null> {
    this.asked.push("models");
    return Promise.resolve(this.models);
  }

  public isTrusted(
    _executable: string,
    { folder }: GrokFolderAsked,
  ): Promise<boolean | null> {
    return Promise.resolve(!this.untrusted.has(folder));
  }

  public realFolder(folder: string): Promise<string> {
    return Promise.resolve(folder);
  }

  public keepServers({
    root,
    name,
    config,
  }: GrokServersFolder): Promise<string> {
    const folder = `${root}/${name}`;
    this.keptServers.set(folder, config);
    return Promise.resolve(folder);
  }

  public conversationPlace(
    _home: string,
    conversationId: string,
  ): Promise<GrokConversationPlace | null> {
    return Promise.resolve(this.places.get(conversationId) ?? null);
  }

  public skipsInstructions(
    _executable: string,
    { folder }: GrokFolderAsked,
  ): Promise<boolean> {
    return Promise.resolve(this.untrusted.has(folder));
  }

  public printed(
    _executable: string,
    request: GrokPrintRequest,
  ): Promise<string | null> {
    this.prints.push(request);
    return Promise.resolve(this.printAnswer);
  }

  public deleteConversation(
    _executable: string,
    { conversationId }: GrokConversationAsked,
  ): Promise<void> {
    this.deleted.push(conversationId);
    return Promise.resolve();
  }

  public listedSkills(
    _executable: string,
    folder: string,
  ): Promise<readonly GrokSkill[] | null> {
    this.asked.push(`skills ${folder}`);
    return Promise.resolve(this.skills);
  }

  public keepHooks(hooks: readonly GrokHook[]): Promise<string> {
    if (!this.keepsHooks) {
      return Promise.reject(new Error("the disk is full"));
    }
    this.keptHooks = hooks;
    return Promise.resolve("/fake/grok-plugin");
  }

  public conversationLines(
    _projectsFolder: string,
    conversationId: string,
  ): Promise<readonly string[] | null> {
    return Promise.resolve(this.conversations.get(conversationId) ?? null);
  }
}
