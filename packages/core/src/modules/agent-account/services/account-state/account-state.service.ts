import { Injectable } from "@nestjs/common";
import { type SignInRead } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import type {
  AccountState,
  ListedAccount,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountProvidersService } from "@repo/core/modules/agent-account/services/account-providers/account-providers.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export interface AccountRead {
  state: AccountState;
  email: string | null;
  plan: string | null;
}

interface Kept extends AccountRead {
  at: number;
}

const READ_AGAIN_MS = 5 * 60 * 1000;

const NEVER_READ: AccountRead = { state: "unknown", email: null, plan: null };

export function isSameEmail(one: string, other: string): boolean {
  return one.trim().toLowerCase() === other.trim().toLowerCase();
}

function readFor(account: ListedAccount, read: SignInRead): AccountRead {
  const stored = { email: account.email, plan: account.plan };
  if (read.kind === "unreadable") {
    return { state: "unknown", ...stored };
  }
  const isAnother =
    account.email !== null &&
    read.email !== null &&
    !isSameEmail(account.email, read.email);
  return read.signedIn && !isAnother
    ? {
        state: "signed-in",
        email: read.email ?? account.email,
        plan: read.plan ?? account.plan,
      }
    : { state: "signed-out", ...stored };
}

@Injectable()
export class AccountStateService {
  private readonly kept = new Map<string, Kept>();
  private readonly reading = new Map<string, Promise<AccountRead>>();

  public constructor(
    private readonly providers: AccountProvidersService,
    private readonly changes: AccountChangesService,
    private readonly clock: ClockService,
  ) {}

  public last(accountId: string): AccountRead {
    return this.kept.get(accountId) ?? NEVER_READ;
  }

  public async current(account: ListedAccount): Promise<AccountRead> {
    const kept = this.kept.get(account.id) ?? null;
    return kept?.state === "signed-in" &&
      this.clock.now().getTime() - kept.at < READ_AGAIN_MS
      ? kept
      : this.read(account);
  }

  public read(account: ListedAccount): Promise<AccountRead> {
    const running = this.reading.get(account.id);
    if (running !== undefined) {
      return running;
    }
    const reading = this.readNow(account).finally(() => {
      if (this.reading.get(account.id) === reading) {
        this.reading.delete(account.id);
      }
    });
    this.reading.set(account.id, reading);
    return reading;
  }

  public forget(accountId: string): void {
    this.kept.delete(accountId);
    this.reading.delete(accountId);
  }

  private async readNow(account: ListedAccount): Promise<AccountRead> {
    const read = readFor(
      account,
      await this.providers.of(account.provider).read(account),
    );
    const before = this.last(account.id);
    this.kept.set(account.id, { ...read, at: this.clock.now().getTime() });
    if (
      before.state !== read.state ||
      before.email !== read.email ||
      before.plan !== read.plan
    ) {
      this.changes.changed();
    }
    return read;
  }
}
