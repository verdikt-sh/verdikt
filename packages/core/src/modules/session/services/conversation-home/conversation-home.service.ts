import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  type AccountConversations,
  AgentAccountService,
} from "@repo/core/modules/agent-account/agent-account.service";
import {
  type AgentConversation,
  type AgentProviderPort,
  type CarriedConversation,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
  type LocatedConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { ConversationFileDomainService } from "@repo/core/modules/session/domain/services/conversation-file/conversation-file.domain-service";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";

const SEPARATOR = "/";

export interface AgentConversationPlace extends ConversationPlace {
  agent: string;
}

@Injectable()
export class ConversationHomeService {
  private readonly homes = new Map<string, AccountConversations>();

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    private readonly files: ConversationFileDomainService,
    private readonly accounts: AgentAccountService,
    private readonly agents: AgentProviderService,
  ) {}

  public placeOf(session: SessionAggregate): LocatedConversation | null {
    const { agent, conversationId, conversationFile: file } = session;
    const conversation =
      this.agents.find(agent)?.sessions?.conversation ?? null;
    return file === null
      ? null
      : this.besideIt({ conversationId, file }, conversation);
  }

  public besideIt(
    place: ConversationPlace,
    conversation: AgentConversation | null,
  ): LocatedConversation {
    return { ...place, beside: conversation?.sidePlaces?.(place.file) ?? [] };
  }

  public continuesFromServer({ agent }: SessionAggregate): boolean {
    return (
      this.agents.find(agent)?.sessions?.conversation?.continuesFromServer ===
      true
    );
  }

  public startsIn(sessionId: string, home: AccountConversations): void {
    this.homes.set(sessionId, home);
  }

  public of(
    sessionId: string,
    conversation: AgentConversation,
  ): AccountConversations {
    const home = this.homes.get(sessionId) ?? null;
    if (home !== null) {
      return home;
    }
    const folder = conversation.folder();
    return { folder, seenAs: folder };
  }

  public async holds(
    home: AccountConversations,
    file: string,
  ): Promise<boolean> {
    return [home.seenAs, ...(await this.foldersOf(home))].some((folder) =>
      file.startsWith(join(folder, SEPARATOR)),
    );
  }

  public fileIn(home: AccountConversations, file: string): string {
    const seen = join(home.seenAs, SEPARATOR);
    return file.startsWith(seen)
      ? join(home.folder, file.slice(seen.length))
      : file;
  }

  public async accepts(
    { file, conversationId }: ConversationPlace,
    {
      home,
      conversation,
    }: { home: AccountConversations; conversation: AgentConversation },
  ): Promise<boolean> {
    return this.files.accepts(file, {
      folders: await this.foldersOf(home),
      isNamed: (inside) => conversation.isNamed(inside, conversationId),
    });
  }

  public carriedTo(
    agent: string,
    { home, file }: { home: AccountConversations; file: string },
  ): CarriedConversation | null {
    return (
      this.agents
        .find(agent)
        ?.sessions?.conversation?.carriedTo(home.folder, file) ?? null
    );
  }

  public async foldersOfAgent(agent: string): Promise<string[]> {
    const provider = this.agents.find(agent);
    const conversation = provider?.sessions?.conversation ?? null;
    return provider === null || conversation === null
      ? []
      : (await this.homesOf(provider, conversation)).map(
          ({ folder }) => folder,
        );
  }

  public async keptFilesOf(
    places: readonly AgentConversationPlace[],
  ): Promise<ReadonlyMap<string, string>> {
    const byAgent = await Promise.all(
      [...Map.groupBy(places, ({ agent }) => agent)].map(([agent, among]) =>
        this.keptAmong(agent, among),
      ),
    );
    return new Map(byAgent.flat());
  }

  private async keptAmong(
    agent: string,
    places: readonly ConversationPlace[],
  ): Promise<[string, string][]> {
    const provider = this.agents.find(agent);
    const conversation = provider?.sessions?.conversation ?? null;
    if (provider === null || conversation === null) {
      return [];
    }
    const homes = await Promise.all(
      (await this.homesOf(provider, conversation)).map(async (home) => ({
        home,
        folders: await this.foldersOf(home),
      })),
    );
    return places.flatMap(({ conversationId, file: told }) =>
      homes.flatMap(({ home, folders }): [string, string][] => {
        const file = this.fileIn(home, told);
        return this.files.accepts(file, {
          folders,
          isNamed: (inside) => conversation.isNamed(inside, conversationId),
        })
          ? [[told, file]]
          : [];
      }),
    );
  }

  private async homesOf(
    { description }: AgentProviderPort,
    conversation: AgentConversation,
  ): Promise<AccountConversations[]> {
    if (description.accounts) {
      return this.accounts.everyConversations(description.id);
    }
    const folder = conversation.folder();
    return [{ folder, seenAs: folder }];
  }

  private async foldersOf({ folder }: AccountConversations): Promise<string[]> {
    const real = await this.store.realPath(folder);
    return real === null || real === folder ? [folder] : [folder, real];
  }
}
