import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  ACCOUNT_FOLDER_PORT,
  type AccountFolderPort,
} from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";
import { ACCOUNT_FOLDER_LAYOUT } from "@repo/core/modules/account-folder/domain/account-folder.catalog";
import type {
  AccountConversations,
  AccountFolderLayout,
  AccountFolderPlace,
  AccountHome,
  KeptFolder,
  OwnHome,
} from "@repo/core/modules/account-folder/domain/account-folder.types";
import { FolderAccountsService } from "@repo/core/modules/account-folder/services/folder-accounts/folder-accounts.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { z } from "zod";

export type {
  AccountConversations,
  AccountFolderLayout,
  AccountHome,
  AccountProgram,
  AccountProgramInput,
  AccountStatus,
  FileSources,
  KeptAccount,
  OwnHome,
  SignInEnd,
  SignInLink,
  SignInListener,
  SignInRead,
  SignInRun,
  SignOutEnd,
  WrittenFile,
} from "@repo/core/modules/account-folder/domain/account-folder.types";
export type { FolderAccountsService };

interface SharedWith {
  accountId: string;
  folder: string;
  own: OwnHome;
}

interface SharedItem extends SharedWith {
  item: string;
}

const COPIES_FILE = ".verdikt-copies.json";
const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;

const copiesSchema = z.record(z.string(), z.string());

function digestOf(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function copiesIn(text: string | null): Record<string, string> {
  try {
    return copiesSchema.parse(JSON.parse(text ?? "{}"));
  } catch {
    return {};
  }
}

@Injectable()
export class AccountFolderService {
  public constructor(
    @Inject(ACCOUNT_FOLDER_PORT) private readonly port: AccountFolderPort,
    @Inject(ACCOUNT_FOLDER_LAYOUT)
    private readonly layout: AccountFolderLayout,
    private readonly logger: LoggingService,
  ) {}

  public accountsOn(home: AccountHome): FolderAccountsService {
    return new FolderAccountsService(this, home, {
      provider: this.layout.provider,
      logger: this.logger,
    });
  }

  public async placeOf(accountId: string): Promise<AccountFolderPlace> {
    const root = this.port.root();
    const folder = join(root, accountId);
    if (dirname(folder) !== root || basename(folder) !== accountId) {
      return { kind: "refused" };
    }
    const entry = await this.port.entryAt(folder);
    if (entry === "missing") {
      return { kind: "missing", folder };
    }
    return entry === "folder"
      ? { kind: "usable", folder }
      : { kind: "refused" };
  }

  public async prepare(accountId: string, own: OwnHome): Promise<string> {
    const place = await this.placeOf(accountId);
    if (place.kind === "refused") {
      throw this.notAnAccountFolder(accountId);
    }
    const { folder } = place;
    if (place.kind === "missing") {
      await this.port.makeFolder(folder, PRIVATE_FOLDER);
    }
    const { seed } = this.layout;
    if (seed !== null) {
      await this.tried({ accountId, folder, own, item: seed.name }, () =>
        this.seed(folder, own),
      );
    }
    await this.share({ accountId, folder, own });
    return folder;
  }

  public async linked(accountId: string, own: OwnHome): Promise<string | null> {
    const place = await this.placeOf(accountId);
    if (place.kind !== "usable") {
      return null;
    }
    await this.share({ accountId, folder: place.folder, own });
    return place.folder;
  }

  public ownConversations({ folder }: OwnHome): AccountConversations {
    const own = join(folder, this.layout.kept[0].seen);
    return { folder: own, seenAs: own };
  }

  public conversationsOf(accountId: string): AccountConversations {
    return this.keptOf(accountId, this.layout.kept[0]);
  }

  public async everyConversations(): Promise<AccountConversations[]> {
    const accountIds = await this.port.foldersIn(this.conversationsFolder());
    return accountIds.map((accountId) => this.conversationsOf(accountId));
  }

  public async remove(accountId: string): Promise<void> {
    const place = await this.placeOf(accountId);
    if (place.kind === "refused") {
      throw this.notAnAccountFolder(accountId);
    }
    if (place.kind === "usable") {
      await this.port.removeFolder(place.folder);
    }
    await this.port.removeLeftovers();
  }

  private conversationsFolder(): string {
    return join(dirname(this.port.root()), this.layout.conversations);
  }

  private keptOf(
    accountId: string,
    { kept, seen }: KeptFolder,
  ): AccountConversations {
    return {
      folder: join(this.conversationsFolder(), accountId, kept),
      seenAs: join(this.port.root(), accountId, seen),
    };
  }

  private async share(shared: SharedWith): Promise<void> {
    await this.linkConversations(shared.accountId);
    for (const item of this.layout.links) {
      await this.tried({ ...shared, item }, () => this.linkItem(shared, item));
    }
    for (const item of this.layout.copies) {
      await this.tried({ ...shared, item }, () => this.copyItem(shared, item));
    }
    for (const { name } of this.layout.written) {
      await this.tried({ ...shared, item: name }, () =>
        this.writeItem(shared, name),
      );
    }
  }

  private async tried(
    { accountId, item }: SharedItem,
    share: () => Promise<void>,
  ): Promise<void> {
    try {
      await share();
    } catch (error) {
      this.logger.warn(
        "a shared item of an account folder could not be shared",
        {
          provider: this.layout.provider,
          accountId,
          item,
          err: error,
        },
      );
    }
  }

  private async linkItem(
    { accountId, folder, own }: SharedWith,
    item: string,
  ): Promise<void> {
    const target = join(own.folder, item);
    const here = join(folder, item);
    if ((await this.port.entryAt(target)) === "missing") {
      return;
    }
    const found = await this.port.entryAt(here);
    if (found === "missing") {
      await this.port.link(target, here);
    } else if (found !== "link") {
      this.logger.warn(
        "a shared item of an account folder is held for real, so it is not linked",
        { provider: this.layout.provider, accountId, item },
      );
    }
  }

  private async copyItem(
    { folder, own }: SharedWith,
    item: string,
  ): Promise<void> {
    const copiesPath = join(folder, COPIES_FILE);
    const copies = copiesIn(await this.port.readText(copiesPath));
    const text =
      (await this.port.readText(join(own.folder, item))) ??
      (copies[item] === undefined ? null : "");
    if (text === null) {
      return;
    }
    const path = join(folder, item);
    const digest = digestOf(text);
    if (
      copies[item] === digest &&
      (await this.port.entryAt(path)) !== "missing"
    ) {
      return;
    }
    await this.port.replaceFile({ path, text, mode: PRIVATE_FILE });
    await this.port.replaceFile({
      path: copiesPath,
      text: `${JSON.stringify({ ...copies, [item]: digest }, null, 2)}\n`,
      mode: PRIVATE_FILE,
    });
  }

  private async writeItem(
    { folder, own }: SharedWith,
    name: string,
  ): Promise<void> {
    const file = this.layout.written.find((one) => one.name === name) ?? null;
    if (file === null) {
      return;
    }
    const path = join(folder, name);
    const here = await this.port.readText(path);
    const text = file.textOf({
      own: await this.port.readText(join(own.folder, name)),
      here,
      ownFolder:
        file.ownFolder === null
          ? null
          : await this.realFolder(join(own.folder, file.ownFolder)),
    });
    if (text !== null && text !== here) {
      await this.port.replaceFile({ path, text, mode: PRIVATE_FILE });
    }
  }

  private async realFolder(path: string): Promise<string | null> {
    const real = await this.port.realPath(path);
    return real !== null && (await this.port.entryAt(real)) === "folder"
      ? real
      : null;
  }

  private async linkConversations(accountId: string): Promise<void> {
    for (const one of this.layout.kept) {
      const { folder, seenAs } = this.keptOf(accountId, one);
      await this.port.makeFolder(folder, PRIVATE_FOLDER);
      if ((await this.port.entryAt(seenAs)) === "missing") {
        await this.port.makeFolder(dirname(seenAs), PRIVATE_FOLDER);
        await this.port.link(folder, seenAs);
      }
    }
  }

  private async seed(folder: string, { seedFile }: OwnHome): Promise<void> {
    const { seed } = this.layout;
    if (seed === null || seedFile === null) {
      return;
    }
    const path = join(folder, seed.name);
    if ((await this.port.entryAt(path)) !== "missing") {
      return;
    }
    const own = await this.port.readText(seedFile);
    const text = own === null ? null : seed.textOf(own);
    if (text !== null) {
      await this.port.writeNewFile({ path, text, mode: PRIVATE_FILE });
    }
  }

  private notAnAccountFolder(accountId: string): ArgumentInvalidException {
    return new ArgumentInvalidException(
      "refused to use what is not an account folder of this device",
      { metadata: { provider: this.layout.provider, accountId } },
    );
  }
}
