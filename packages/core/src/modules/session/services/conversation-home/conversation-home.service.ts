import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  type AccountConversations,
  AgentAccountService,
} from "@repo/core/modules/agent-account/agent-account.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { ConversationFileDomainService } from "@repo/core/modules/session/domain/services/conversation-file/conversation-file.domain-service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const PROJECTS_FOLDER = "projects";
const SEPARATOR = "/";

@Injectable()
export class ConversationHomeService {
  private readonly homes = new Map<string, AccountConversations>();

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    private readonly files: ConversationFileDomainService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly accounts: AgentAccountService,
  ) {}

  public startsIn(sessionId: string, home: AccountConversations): void {
    this.homes.set(sessionId, home);
  }

  public of(sessionId: string): AccountConversations {
    const home = this.homes.get(sessionId) ?? null;
    if (home !== null) {
      return home;
    }
    const folder = join(
      this.shellEnvironment.claudeCodeFolder().folder,
      PROJECTS_FOLDER,
    );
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
    home: AccountConversations,
    { file, conversationId }: ConversationPlace,
  ): Promise<boolean> {
    return this.files.accepts(file, {
      conversationId,
      projectsFolders: await this.foldersOf(home),
    });
  }

  public async keptFilesOf(
    places: readonly ConversationPlace[],
  ): Promise<ReadonlyMap<string, string>> {
    if (places.length === 0) {
      return new Map();
    }
    const homes = await Promise.all(
      (await this.accounts.everyConversations()).map(async (home) => ({
        home,
        projectsFolders: await this.foldersOf(home),
      })),
    );
    return new Map(
      places.flatMap(({ conversationId, file: told }) =>
        homes.flatMap(({ home, projectsFolders }): [string, string][] => {
          const file = this.fileIn(home, told);
          return this.files.accepts(file, { conversationId, projectsFolders })
            ? [[told, file]]
            : [];
        }),
      ),
    );
  }

  private async foldersOf({ folder }: AccountConversations): Promise<string[]> {
    const real = await this.store.realPath(folder);
    return real === null || real === folder ? [folder] : [folder, real];
  }
}
