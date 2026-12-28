import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { accountEnvironment } from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.constants";
import {
  type AuthStatus,
  CLAUDE_ACCOUNT_PORT,
  type ClaudeAccountInput,
  type ClaudeAccountPort,
  type SignInListener,
  type SignInRun,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import {
  type AccountConversations,
  AccountFolderService,
} from "@repo/core/modules/claude-account/services/account-folder/account-folder.service";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export type { AccountConversations, SignInListener, SignInRun };

export interface ClaudeAccount {
  id: string;
  own: boolean;
}

export type AccountStatus = Exclude<AuthStatus, { kind: "overridden" }>;

const SIGNED_OUT: AccountStatus = {
  kind: "read",
  loggedIn: false,
  email: null,
  plan: null,
};
const UNREADABLE: AccountStatus = { kind: "unreadable" };
const PROJECTS = "projects";

@Injectable()
export class ClaudeAccountService {
  public constructor(
    @Inject(CLAUDE_ACCOUNT_PORT) private readonly auth: ClaudeAccountPort,
    private readonly folders: AccountFolderService,
    private readonly claudeCode: ClaudeCodeService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
  ) {}

  public async statusOf(account: ClaudeAccount): Promise<AccountStatus> {
    const executable = (await this.claudeCode.find())?.path ?? null;
    if (executable === null) {
      return UNREADABLE;
    }
    const folder = await this.usableFolder(account);
    if (folder === "missing") {
      return SIGNED_OUT;
    }
    if (folder === "unreadable") {
      return UNREADABLE;
    }
    const status = await this.auth.status(
      this.inputOf(account, { executable, ...folder }),
    );
    if (status.kind !== "overridden") {
      return status;
    }
    this.logger.warn(
      "a Claude account is not used, as Claude Code signs in another way there",
      { accountId: account.id, by: status.by },
    );
    return SIGNED_OUT;
  }

  public async signIn(
    account: ClaudeAccount,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const { path } = await this.claudeCode.required();
    const folder = account.own
      ? await this.home()
      : await this.folders.prepare(account.id);
    return this.auth.signIn(
      this.inputOf(account, { executable: path, folder }),
      listener,
    );
  }

  public async signOut(account: ClaudeAccount): Promise<boolean> {
    const executable = (await this.claudeCode.find())?.path ?? null;
    const place = await this.folders.placeOf(account.id);
    if (account.own || place.kind === "refused" || executable === null) {
      return false;
    }
    if (place.kind === "missing") {
      return true;
    }
    const input = this.inputOf(account, { executable, folder: place.folder });
    const status = await this.auth.status(input);
    if (status.kind === "read" && !status.loggedIn) {
      return true;
    }
    return (await this.auth.signOut(input)).exitCode === 0;
  }

  public remove(accountId: string): Promise<void> {
    return this.folders.remove(accountId);
  }

  public async environmentOf(
    account: ClaudeAccount,
  ): Promise<Record<string, string> | null> {
    if (account.own) {
      return {};
    }
    const folder = await this.folders.linked(account.id);
    return folder === null ? null : accountEnvironment({ folder, own: false });
  }

  public async conversationsOf(
    account: ClaudeAccount,
  ): Promise<AccountConversations> {
    return account.own
      ? this.ownConversations()
      : this.folders.conversationsOf(account.id);
  }

  public async everyConversations(): Promise<AccountConversations[]> {
    return [
      await this.ownConversations(),
      ...(await this.folders.everyConversations()),
    ];
  }

  private async ownConversations(): Promise<AccountConversations> {
    await this.shellEnvironment.whenUsable();
    const folder = join(
      this.shellEnvironment.claudeCodeFolder().folder,
      PROJECTS,
    );
    return { folder, seenAs: folder };
  }

  private async usableFolder(
    account: ClaudeAccount,
  ): Promise<{ folder: string } | "missing" | "unreadable"> {
    if (account.own) {
      return { folder: await this.home() };
    }
    try {
      const place = await this.folders.placeOf(account.id);
      return place.kind === "usable" ? { folder: place.folder } : "missing";
    } catch (error) {
      this.logger.warn("the folder of a Claude account could not be read", {
        accountId: account.id,
        err: error,
      });
      return "unreadable";
    }
  }

  private inputOf(
    account: ClaudeAccount,
    { executable, folder }: { executable: string; folder: string },
  ): ClaudeAccountInput {
    return { accountId: account.id, executable, folder, own: account.own };
  }

  private async home(): Promise<string> {
    await this.shellEnvironment.whenUsable();
    return this.shellEnvironment.agentHome();
  }
}
