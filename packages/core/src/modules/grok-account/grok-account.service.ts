import { Inject, Injectable } from "@nestjs/common";
import {
  AccountFolderService,
  type FolderAccountsService,
  type OwnHome,
} from "@repo/core/modules/account-folder/account-folder.service";
import { accountEnvironment } from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.constants";
import {
  GROK_ACCOUNT_PORT,
  type GrokAccountPort,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";
import { GrokService } from "@repo/core/modules/grok/grok.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

@Injectable()
export class GrokAccountService {
  public constructor(
    @Inject(GROK_ACCOUNT_PORT) private readonly program: GrokAccountPort,
    private readonly folders: AccountFolderService,
    private readonly grok: GrokService,
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public accounts(): FolderAccountsService {
    return this.folders.accountsOn({
      program: this.program,
      locate: () => this.grok.locate(),
      required: () => this.grok.required(),
      own: () => this.own(),
      environmentIn: (folder) => accountEnvironment({ folder, own: false }),
    });
  }

  private async own(): Promise<OwnHome> {
    await this.shellEnvironment.whenUsable();
    return {
      folder: this.grok.home(),
      userHome: this.shellEnvironment.agentHome(),
      seedFile: null,
    };
  }
}
