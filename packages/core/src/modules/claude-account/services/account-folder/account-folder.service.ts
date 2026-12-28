import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  ACCOUNT_FOLDER_PORT,
  type AccountFolderPort,
} from "@repo/core/modules/claude-account/adapters/account-folder/account-folder.port";
import { SHARED_ITEMS } from "@repo/core/modules/claude-account/services/account-folder/account-folder.config";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type ClaudeCodeFolder,
  ShellEnvironmentService,
} from "@repo/core/modules/shell-environment/shell-environment.service";

export type AccountFolderPlace =
  | { kind: "usable"; folder: string }
  | { kind: "missing"; folder: string }
  | { kind: "refused" };

export interface AccountConversations {
  folder: string;
  seenAs: string;
}

interface AccountFolderLinks {
  accountId: string;
  folder: string;
  own: ClaudeCodeFolder;
}

const ACCOUNT_SETTINGS_FILE = ".claude.json";
const SIGN_IN_KEYS: ReadonlySet<string> = new Set([
  "oauthAccount",
  "primaryApiKey",
  "customApiKeyResponses",
]);
const PROJECTS = "projects";
const CONVERSATIONS_FOLDER = "claude-conversations";
const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;

@Injectable()
export class AccountFolderService {
  public constructor(
    @Inject(ACCOUNT_FOLDER_PORT) private readonly port: AccountFolderPort,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
  ) {}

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

  public async prepare(accountId: string): Promise<string> {
    const place = await this.placeOf(accountId);
    if (place.kind === "refused") {
      throw this.notAnAccountFolder(accountId);
    }
    const own = await this.ownFolder();
    if (place.kind === "missing") {
      await this.port.makeFolder(place.folder, PRIVATE_FOLDER);
    }
    await this.seed(place.folder, own);
    await this.linkConversations(accountId);
    await this.linkMissing({ accountId, folder: place.folder, own });
    return place.folder;
  }

  public async linked(accountId: string): Promise<string | null> {
    const place = await this.placeOf(accountId);
    if (place.kind !== "usable") {
      return null;
    }
    await this.linkConversations(accountId);
    await this.linkMissing({
      accountId,
      folder: place.folder,
      own: await this.ownFolder(),
    });
    return place.folder;
  }

  public conversationsOf(accountId: string): AccountConversations {
    return {
      folder: join(this.conversationsFolder(), accountId),
      seenAs: join(this.port.root(), accountId, PROJECTS),
    };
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
    return join(dirname(this.port.root()), CONVERSATIONS_FOLDER);
  }

  private async ownFolder(): Promise<ClaudeCodeFolder> {
    await this.shellEnvironment.whenUsable();
    return this.shellEnvironment.claudeCodeFolder();
  }

  private async linkMissing({
    accountId,
    folder,
    own,
  }: AccountFolderLinks): Promise<void> {
    for (const item of SHARED_ITEMS) {
      const target = join(own.folder, item);
      const here = join(folder, item);
      try {
        if ((await this.port.entryAt(target)) === "missing") {
          continue;
        }
        const found = await this.port.entryAt(here);
        if (found === "missing") {
          await this.port.link(target, here);
        } else if (found !== "link") {
          this.logger.warn(
            "a shared item of a Claude account folder is held for real, so it is not linked",
            { accountId, item },
          );
        }
      } catch (error) {
        this.logger.warn(
          "a shared item of a Claude account folder could not be linked",
          { accountId, item, err: error },
        );
      }
    }
  }

  private async linkConversations(accountId: string): Promise<void> {
    const { folder, seenAs } = this.conversationsOf(accountId);
    await this.port.makeFolder(folder, PRIVATE_FOLDER);
    if ((await this.port.entryAt(seenAs)) === "missing") {
      await this.port.link(folder, seenAs);
    }
  }

  private async seed(folder: string, own: ClaudeCodeFolder): Promise<void> {
    const settings = join(folder, ACCOUNT_SETTINGS_FILE);
    if ((await this.port.entryAt(settings)) !== "missing") {
      return;
    }
    const text = await this.port.readText(own.settingsFile);
    const seeded = text === null ? null : this.seededSettings(text);
    if (seeded !== null) {
      await this.port.writeNewFile({
        path: settings,
        text: seeded,
        mode: PRIVATE_FILE,
      });
    }
  }

  private seededSettings(own: string): string | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(own);
    } catch {
      return null;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const kept = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => !SIGN_IN_KEYS.has(key)),
    );
    return `${JSON.stringify(kept, null, 2)}\n`;
  }

  private notAnAccountFolder(accountId: string): ArgumentInvalidException {
    return new ArgumentInvalidException(
      "refused to use what is not a Claude account folder of this device",
      { metadata: { accountId } },
    );
  }
}
