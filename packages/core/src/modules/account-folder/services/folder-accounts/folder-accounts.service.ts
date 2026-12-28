import type { AccountFolderService } from "@repo/core/modules/account-folder/account-folder.service";
import type {
  AccountConversations,
  AccountFolderPlace,
  AccountHome,
  AccountProgramInput,
  KeptAccount,
  SignInListener,
  SignInRead,
  SignInRun,
} from "@repo/core/modules/account-folder/domain/account-folder.types";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";

interface FolderAccountsOptions {
  provider: string;
  logger: LoggingService;
}

const SIGNED_OUT: SignInRead = {
  kind: "read",
  signedIn: false,
  email: null,
  plan: null,
};
const UNREADABLE: SignInRead = { kind: "unreadable" };

export class FolderAccountsService {
  public constructor(
    private readonly folders: AccountFolderService,
    private readonly home: AccountHome,
    private readonly options: FolderAccountsOptions,
  ) {}

  public async read(account: KeptAccount): Promise<SignInRead> {
    const executable = await this.home.locate();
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
    const status = await this.home.program.status(
      this.inputOf(account, { executable, ...folder }),
    );
    if (status.kind !== "outside-sign-in") {
      return status;
    }
    this.options.logger.warn(
      "an account is not used, as its agent signs in another way there",
      {
        provider: this.options.provider,
        accountId: account.id,
        by: status.by,
      },
    );
    return SIGNED_OUT;
  }

  public async signIn(
    account: KeptAccount,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const executable = await this.home.required();
    const own = await this.home.own();
    const folder = account.own
      ? own.userHome
      : await this.folders.prepare(account.id, own);
    return this.home.program.signIn(
      this.inputOf(account, { executable, folder }),
      listener,
    );
  }

  public async signOut(account: KeptAccount): Promise<boolean> {
    if (account.own) {
      return false;
    }
    const executable = await this.home.locate();
    const place = await this.folders.placeOf(account.id);
    if (place.kind === "refused" || executable === null) {
      return false;
    }
    if (place.kind === "missing") {
      return true;
    }
    const input = this.inputOf(account, { executable, folder: place.folder });
    const status = await this.home.program.status(input);
    if (status.kind === "read" && !status.signedIn) {
      return true;
    }
    return (await this.home.program.signOut(input)).exitCode === 0;
  }

  public async remove(account: KeptAccount): Promise<void> {
    if (!account.own) {
      await this.folders.remove(account.id);
    }
  }

  public async environmentOf(
    account: KeptAccount,
  ): Promise<Record<string, string> | null> {
    if (account.own) {
      return {};
    }
    const folder = await this.folders.linked(account.id, await this.home.own());
    return folder === null ? null : this.home.environmentIn(folder);
  }

  public async conversationsOf(
    account: KeptAccount,
  ): Promise<AccountConversations> {
    return account.own
      ? this.folders.ownConversations(await this.home.own())
      : this.folders.conversationsOf(account.id);
  }

  public async everyConversations(): Promise<AccountConversations[]> {
    return [
      this.folders.ownConversations(await this.home.own()),
      ...(await this.folders.everyConversations()),
    ];
  }

  private async usableFolder(
    account: KeptAccount,
  ): Promise<{ folder: string } | "missing" | "unreadable"> {
    if (account.own) {
      return { folder: (await this.home.own()).userHome };
    }
    let place: AccountFolderPlace;
    try {
      place = await this.folders.placeOf(account.id);
    } catch (error) {
      this.options.logger.warn("the folder of an account could not be read", {
        provider: this.options.provider,
        accountId: account.id,
        err: error,
      });
      return "unreadable";
    }
    return place.kind === "usable" ? { folder: place.folder } : "missing";
  }

  private inputOf(
    account: KeptAccount,
    { executable, folder }: { executable: string; folder: string },
  ): AccountProgramInput {
    return { accountId: account.id, executable, folder, own: account.own };
  }
}
