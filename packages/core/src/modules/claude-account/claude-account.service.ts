import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  CLAUDE_AUTH_PORT,
  type ClaudeAuthInput,
  type ClaudeAuthPort,
} from "@repo/core/modules/claude-account/adapters/claude-auth/claude-auth.port";
import {
  CLAUDE_ACCOUNT_REPOSITORY,
  type ClaudeAccountRepositoryPort,
} from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository.port";
import { DEFAULT_ACCOUNT_ID } from "@repo/core/modules/claude-account/domain/claude-account.catalog";
import type {
  AccountLevel,
  AccountStart,
  AccountState,
  ClaudeAccountView,
  ResolvedAccount,
  SignInChange,
  StartingAccount,
} from "@repo/core/modules/claude-account/domain/claude-account.types";
import {
  ClaudeAccountAggregate,
  type SignedInAs,
} from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import {
  ClaudeAccountNotFoundException,
  ClaudeAccountSignOutFailedException,
  ClaudeAccountUnavailableException,
} from "@repo/core/modules/claude-account/domain/claude-account/claude-account.exceptions";
import { AccountFolderService } from "@repo/core/modules/claude-account/services/account-folder/account-folder.service";
import { ClaudeAccountResolverService } from "@repo/core/modules/claude-account/services/account-resolver/claude-account-resolver.service";
import {
  SESSIONS_ON_ACCOUNT,
  type SessionsOnAccount,
} from "@repo/core/modules/claude-account/services/sessions-on-account/sessions-on-account.port";
import {
  SignInService,
  type WatchSignInOptions,
} from "@repo/core/modules/claude-account/services/sign-in/sign-in.service";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export type {
  AccountStart,
  ClaudeAccountView,
  ResolvedAccount,
  SessionsOnAccount,
  StartingAccount,
};

const DEFAULT_VIEW: ClaudeAccountView = {
  id: DEFAULT_ACCOUNT_ID,
  kind: "default",
  name: null,
  state: "not-read",
  email: null,
  plan: null,
};

export interface AddClaudeAccountInput {
  name: string;
}

export interface SignInInput {
  accountId: string;
}

export interface EnterSignInCodeInput {
  accountId: string;
  code: string;
}

export interface RemoveClaudeAccountInput {
  accountId: string;
}

export interface RenameClaudeAccountInput {
  accountId: string;
  name: string;
}

interface Unavailable {
  accountId: string;
  accountName: string | null;
  level: AccountLevel;
  reason: "removed" | "signed-out";
}

interface SignInRead {
  accountId: string;
  executable: string | null;
  folder: string;
}

interface StartState {
  folder: string | null;
  read: AccountState;
}

interface StateRead {
  state: AccountState;
  email: string | null;
  plan: string | null;
}

@Injectable()
export class ClaudeAccountService {
  private readonly removals = new Map<string, Promise<void>>();
  private readonly inFlight = new Map<string, Set<Promise<unknown>>>();

  public constructor(
    @Inject(CLAUDE_ACCOUNT_REPOSITORY)
    private readonly accounts: ClaudeAccountRepositoryPort,
    private readonly folders: AccountFolderService,
    @Inject(CLAUDE_AUTH_PORT) private readonly auth: ClaudeAuthPort,
    private readonly claudeCode: ClaudeCodeService,
    private readonly clock: ClockService,
    private readonly signIns: SignInService,
    private readonly resolver: ClaudeAccountResolverService,
    private readonly logger: LoggingService,
    @Inject(SESSIONS_ON_ACCOUNT) private sessions: SessionsOnAccount,
  ) {}

  public turnOffWith(sessions: SessionsOnAccount): void {
    this.sessions = sessions;
  }

  public async list(): Promise<ClaudeAccountView[]> {
    const added = await this.accounts.findAll();
    if (added.length === 0) {
      return [DEFAULT_VIEW];
    }
    const executable = await this.executable();
    const views = await Promise.all(
      added.map((account) => this.viewOf(account, executable)),
    );
    return [DEFAULT_VIEW, ...views];
  }

  public async add({
    name,
  }: AddClaudeAccountInput): Promise<ClaudeAccountView> {
    const at = this.clock.now();
    const account = ClaudeAccountAggregate.add({ id: uuidV7(at), name, at });
    const { path } = await this.claudeCode.required();
    const folder = await this.folders.prepare(account.id);
    await this.accounts.save(account);
    await this.startSignIn({ accountId: account.id, executable: path, folder });
    return this.viewWith(account, {
      state: "signing-in",
      email: null,
      plan: null,
    });
  }

  public async signInAgain({ accountId }: SignInInput): Promise<void> {
    await this.whileKept(accountId, () => this.signInAgainNow(accountId));
  }

  public watchSignIn(
    { accountId }: SignInInput,
    options: WatchSignInOptions,
  ): AsyncGenerator<SignInChange> {
    return this.signIns.watch(accountId, options);
  }

  public async enterSignInCode({
    accountId,
    code,
  }: EnterSignInCodeInput): Promise<void> {
    await this.added(accountId);
    this.signIns.enterCode(accountId, code);
  }

  public async cancelSignIn({ accountId }: SignInInput): Promise<void> {
    await this.signIns.cancel(accountId);
  }

  public async rename({
    accountId,
    name,
  }: RenameClaudeAccountInput): Promise<ClaudeAccountView> {
    const account = await this.whileKept(accountId, () =>
      this.renamedNow(accountId, name),
    );
    return this.viewOf(account, await this.executable());
  }

  public remove({ accountId }: RemoveClaudeAccountInput): Promise<void> {
    const running = this.removals.get(accountId);
    if (running !== undefined) {
      return running;
    }
    const removal = this.removeNow(accountId).finally(() => {
      this.removals.delete(accountId);
    });
    this.removals.set(accountId, removal);
    return removal;
  }

  public async startingAccount(
    start: AccountStart,
    accepted: (resolved: ResolvedAccount) => void = () => undefined,
  ): Promise<StartingAccount> {
    const { choice, level } = await this.resolver.resolve(start);
    if (choice.kind === "default") {
      accepted({ choice, level });
      return { choice, level, env: {} };
    }
    const { accountId } = choice;
    const account = await this.accounts.getById(accountId);
    const refusal = { accountId, accountName: account?.name ?? null, level };
    if (account === null || this.removals.has(accountId)) {
      throw this.unavailable({ ...refusal, reason: "removed" });
    }
    const state = await this.whileHeld(accountId, this.startState(accountId));
    if (this.removals.has(accountId) || state.folder === null) {
      throw this.unavailable({ ...refusal, reason: "removed" });
    }
    if (!this.isUsable(state.read)) {
      throw this.unavailable({ ...refusal, reason: "signed-out" });
    }
    accepted({ choice, level });
    return { choice, level, env: { CLAUDE_CONFIG_DIR: state.folder } };
  }

  private async signInAgainNow(accountId: string): Promise<void> {
    const account = await this.added(accountId);
    const { path } = await this.claudeCode.required();
    const folder = await this.folders.prepare(account.id);
    await this.startSignIn({ accountId: account.id, executable: path, folder });
  }

  private async removeNow(accountId: string): Promise<void> {
    const account = await this.added(accountId);
    await Promise.allSettled(this.inFlight.get(accountId) ?? new Set());
    await this.signIns.cancel(accountId);
    await this.sessions.turnOffOn(accountId);
    await this.signOut(accountId);
    await this.folders.remove(accountId);
    await this.accounts.delete(account);
  }

  private async startState(accountId: string): Promise<StartState> {
    const folder = await this.folders.linked(accountId);
    if (folder === null) {
      return { folder, read: "unknown" };
    }
    const executable = await this.executable();
    const { state } = await this.signInOf({ accountId, executable, folder });
    if (state === "unknown" && executable !== null) {
      this.logger.warn(
        "the sign-in of a Claude account could not be read before a start",
        { accountId },
      );
    }
    return { folder, read: state };
  }

  private whileKept<T>(accountId: string, work: () => Promise<T>): Promise<T> {
    if (this.removals.has(accountId)) {
      return Promise.reject(this.notHeld(accountId));
    }
    return this.whileHeld(accountId, work());
  }

  private async renamedNow(
    accountId: string,
    name: string,
  ): Promise<ClaudeAccountAggregate> {
    const account = await this.added(accountId);
    account.rename(name, this.clock.now());
    await this.accounts.save(account);
    return account;
  }

  private async whileHeld<T>(accountId: string, work: Promise<T>): Promise<T> {
    const running = this.inFlight.get(accountId) ?? new Set<Promise<unknown>>();
    this.inFlight.set(accountId, running);
    running.add(work);
    try {
      return await work;
    } finally {
      running.delete(work);
      if (running.size === 0) {
        this.inFlight.delete(accountId);
      }
    }
  }

  private async signOut(accountId: string): Promise<void> {
    const executable = await this.executable();
    const place = await this.folders.placeOf(accountId);
    if (executable === null || place.kind !== "usable") {
      return;
    }
    const { folder } = place;
    const { exitCode } = await this.auth.signOut({
      accountId,
      executable,
      folder,
    });
    if (exitCode !== 0) {
      throw new ClaudeAccountSignOutFailedException(
        "claude could not sign the Claude account out, so nothing was removed",
        { metadata: { accountId, exitCode } },
      );
    }
  }

  private isUsable(state: AccountState): boolean {
    return state === "signed-in" || state === "unknown";
  }

  private async startSignIn(auth: ClaudeAuthInput): Promise<void> {
    await this.signIns.start({
      auth,
      settle: () => this.settleSignIn(auth),
      record: (signedIn) => this.recordSignIn(auth.accountId, signedIn),
    });
  }

  private async settleSignIn(auth: ClaudeAuthInput): Promise<SignInChange> {
    const status = await this.auth.status(auth);
    if (status.kind !== "read" || !status.loggedIn) {
      return { kind: "failed", reason: "not-signed-in" };
    }
    return { kind: "signed-in", email: status.email, plan: status.plan };
  }

  private async recordSignIn(
    accountId: string,
    signedIn: SignedInAs,
  ): Promise<void> {
    const account = await this.accounts.getById(accountId);
    if (account !== null) {
      account.signedIn(signedIn, this.clock.now());
      await this.accounts.save(account);
    }
  }

  private async added(accountId: string): Promise<ClaudeAccountAggregate> {
    if (accountId !== DEFAULT_ACCOUNT_ID) {
      const account = await this.accounts.getById(accountId);
      if (account !== null) {
        return account;
      }
    }
    throw this.notHeld(accountId);
  }

  private async executable(): Promise<string | null> {
    return (await this.claudeCode.find())?.path ?? null;
  }

  private async viewOf(
    account: ClaudeAccountAggregate,
    executable: string | null,
  ): Promise<ClaudeAccountView> {
    return this.viewWith(account, await this.stateOf(account, executable));
  }

  private async stateOf(
    account: ClaudeAccountAggregate,
    executable: string | null,
  ): Promise<StateRead> {
    const stored = { email: account.email, plan: account.plan };
    if (this.signIns.isLive(account.id)) {
      return { state: "signing-in", ...stored };
    }
    if (this.removals.has(account.id)) {
      return { state: "unknown", ...stored };
    }
    return this.whileHeld(account.id, this.folderStateOf(account, executable));
  }

  private async folderStateOf(
    account: ClaudeAccountAggregate,
    executable: string | null,
  ): Promise<StateRead> {
    const stored = { email: account.email, plan: account.plan };
    const place = await this.folders.placeOf(account.id).catch((error) => {
      this.logger.warn("the folder of a Claude account could not be read", {
        accountId: account.id,
        err: error,
      });
      return null;
    });
    if (place === null) {
      return { state: "unknown", ...stored };
    }
    if (place.kind !== "usable") {
      return { state: "signed-out", ...stored };
    }
    const read = await this.signInOf({
      accountId: account.id,
      executable,
      folder: place.folder,
    });
    return read.state === "signed-in" ? read : { ...read, ...stored };
  }

  private async signInOf({
    accountId,
    executable,
    folder,
  }: SignInRead): Promise<StateRead> {
    const unread = { email: null, plan: null };
    if (executable === null) {
      return { state: "unknown", ...unread };
    }
    const status = await this.auth.status({ accountId, executable, folder });
    if (status.kind === "unreadable") {
      return { state: "unknown", ...unread };
    }
    return status.loggedIn
      ? { state: "signed-in", email: status.email, plan: status.plan }
      : { state: "signed-out", ...unread };
  }

  private viewWith(
    account: ClaudeAccountAggregate,
    read: StateRead,
  ): ClaudeAccountView {
    return { id: account.id, kind: "added", name: account.name, ...read };
  }

  private notHeld(accountId: string): ClaudeAccountNotFoundException {
    return new ClaudeAccountNotFoundException(
      "no Claude account has this id on this device",
      { metadata: { accountId } },
    );
  }

  private unavailable(refusal: Unavailable): ClaudeAccountUnavailableException {
    return new ClaudeAccountUnavailableException(
      "the Claude account of this start is signed out or removed",
      { metadata: { ...refusal } },
    );
  }
}
