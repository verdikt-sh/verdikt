import { Inject, Injectable } from "@nestjs/common";
import {
  AccountFolderService,
  type FolderAccountsService,
  type OwnHome,
} from "@repo/core/modules/account-folder/account-folder.service";
import { accountEnvironment } from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.constants";
import {
  CODEX_ACCOUNT_PORT,
  type CodexAccountPort,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

@Injectable()
export class CodexAccountService {
  public constructor(
    @Inject(CODEX_ACCOUNT_PORT) private readonly program: CodexAccountPort,
    private readonly folders: AccountFolderService,
    private readonly codex: CodexService,
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public accounts(): FolderAccountsService {
    return this.folders.accountsOn({
      program: this.program,
      locate: () => this.codex.locate(),
      required: () => this.codex.required(),
      own: () => this.own(),
      environmentIn: (folder) => accountEnvironment({ folder, own: false }),
    });
  }

  private async own(): Promise<OwnHome> {
    await this.shellEnvironment.whenUsable();
    return {
      folder: this.codex.home(),
      userHome: this.shellEnvironment.agentHome(),
      seedFile: null,
    };
  }
}
