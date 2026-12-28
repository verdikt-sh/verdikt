import { Inject, Injectable } from "@nestjs/common";
import {
  AccountFolderService,
  type FolderAccountsService,
  type OwnHome,
} from "@repo/core/modules/account-folder/account-folder.service";
import { accountEnvironment } from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.constants";
import {
  CLAUDE_ACCOUNT_PORT,
  type ClaudeAccountPort,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

@Injectable()
export class ClaudeAccountService {
  public constructor(
    @Inject(CLAUDE_ACCOUNT_PORT) private readonly program: ClaudeAccountPort,
    private readonly folders: AccountFolderService,
    private readonly claudeCode: ClaudeCodeService,
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public accounts(): FolderAccountsService {
    return this.folders.accountsOn({
      program: this.program,
      locate: async () => (await this.claudeCode.find())?.path ?? null,
      required: async () => (await this.claudeCode.required()).path,
      own: () => this.own(),
      environmentIn: (folder) => accountEnvironment({ folder, own: false }),
    });
  }

  private async own(): Promise<OwnHome> {
    await this.shellEnvironment.whenUsable();
    const { folder, settingsFile } = this.shellEnvironment.claudeCodeFolder();
    return {
      folder,
      userHome: this.shellEnvironment.agentHome(),
      seedFile: settingsFile,
    };
  }
}
