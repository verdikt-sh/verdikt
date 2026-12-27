import type {
  AccountConversations,
  AccountProviderPort,
  ProviderAccount,
  SignInEnd,
  SignInListener,
  SignInRead,
  SignInRun,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";

export interface FakeSignIn {
  email: string;
  code: string;
}

const SIGNED_OUT: SignInRead = {
  kind: "read",
  signedIn: false,
  email: null,
  plan: null,
};

const LINK = {
  url: "https://example.com/sign-in",
  manualUrl: "https://example.com/sign-in/manual",
};

const OWN_CONVERSATIONS: AccountConversations = {
  folder: "/own/projects",
  seenAs: "/own/projects",
};

export class FakeAccountProviderAdapter implements AccountProviderPort {
  public readonly reads: string[] = [];
  public readonly removed: string[] = [];
  public readonly signedOut: string[] = [];
  private refusesSignOut = false;
  private readonly unreadable = new Map<string, number>();
  private readonly signIns = new Map<string, SignInRead>();
  private readonly folders = new Set<string>();
  private next: FakeSignIn = { email: "alex@example.com", code: "code" };

  public constructor(
    private readonly ownConversations: () => Promise<AccountConversations> = () =>
      Promise.resolve(OWN_CONVERSATIONS),
  ) {}

  public signsInAs(next: Partial<FakeSignIn>): void {
    this.next = { ...this.next, ...next };
  }

  public refuseSignOut(): void {
    this.refusesSignOut = true;
  }

  public allowSignOut(): void {
    this.refusesSignOut = false;
  }

  public cannotRead(accountId: string, times: number): void {
    this.unreadable.set(accountId, times);
  }

  public answer(accountId: string, read: SignInRead): void {
    this.signIns.set(accountId, read);
    this.folders.add(accountId);
  }

  public signedInAs(accountId: string, email: string): void {
    this.answer(accountId, {
      kind: "read",
      signedIn: true,
      email,
      plan: "max",
    });
  }

  public signedOutNow(accountId: string): void {
    this.answer(accountId, SIGNED_OUT);
  }

  public read({ id }: ProviderAccount): Promise<SignInRead> {
    this.reads.push(id);
    const left = this.unreadable.get(id) ?? 0;
    if (left > 0) {
      this.unreadable.set(id, left - 1);
      return Promise.resolve({ kind: "unreadable" });
    }
    return Promise.resolve(this.signIns.get(id) ?? SIGNED_OUT);
  }

  public signIn(
    { id }: ProviderAccount,
    listener: SignInListener,
  ): Promise<SignInRun> {
    this.folders.add(id);
    const ended = Promise.withResolvers<SignInEnd>();
    queueMicrotask(() => {
      listener.onLink(LINK);
    });
    return Promise.resolve({
      write: (code: string): void => {
        const { email, code: expected } = this.next;
        if (code === expected) {
          this.signedInAs(id, email);
        }
        ended.resolve({ exitCode: code === expected ? 0 : 1, timedOut: false });
      },
      cancel: (): Promise<void> => {
        ended.resolve({ exitCode: null, timedOut: false });
        return Promise.resolve();
      },
      ended: ended.promise,
    });
  }

  public signOut({ id, own }: ProviderAccount): Promise<boolean> {
    if (own || this.refusesSignOut) {
      return Promise.resolve(false);
    }
    this.signedOut.push(id);
    this.signIns.set(id, SIGNED_OUT);
    return Promise.resolve(true);
  }

  public remove({ id, own }: ProviderAccount): Promise<void> {
    if (!own) {
      this.removed.push(id);
      this.folders.delete(id);
      this.signIns.delete(id);
    }
    return Promise.resolve();
  }

  public environmentOf({
    id,
    own,
  }: ProviderAccount): Promise<Record<string, string> | null> {
    if (own) {
      return Promise.resolve({});
    }
    return Promise.resolve(
      this.folders.has(id) ? { FAKE_ACCOUNT_FOLDER: `/accounts/${id}` } : null,
    );
  }

  public conversationsOf({
    id,
    own,
  }: ProviderAccount): Promise<AccountConversations> {
    return own
      ? this.ownConversations()
      : Promise.resolve({
          folder: `/conversations/${id}`,
          seenAs: `/accounts/${id}/projects`,
        });
  }
}
