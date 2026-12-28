import type {
  AccountProgramInput,
  AccountStatus,
  GrokAccountPort,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";

const SIGNED_OUT: AccountStatus = {
  kind: "read",
  signedIn: false,
  email: null,
  plan: null,
};

export class FakeGrokAccountAdapter implements GrokAccountPort {
  private readonly statuses = new Map<string, AccountStatus>();
  private next: AccountStatus = {
    kind: "read",
    signedIn: true,
    email: "test@verdikt.invalid",
    plan: null,
  };

  public signsInAs(status: AccountStatus): void {
    this.next = status;
  }

  public answer(folder: string, status: AccountStatus): void {
    this.statuses.set(folder, status);
  }

  public status({ folder }: AccountProgramInput): Promise<AccountStatus> {
    return Promise.resolve(this.statuses.get(folder) ?? SIGNED_OUT);
  }

  public signIn(
    { folder }: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const run = { cancelled: false };
    const ended = Promise.resolve().then(() => {
      if (run.cancelled) {
        return { exitCode: null, timedOut: false };
      }
      listener.onLink({
        url: "https://example.com/sign-in",
        manualUrl: null,
        opened: true,
      });
      this.statuses.set(folder, this.next);
      return { exitCode: 0, timedOut: false };
    });
    return Promise.resolve({
      write: () => undefined,
      cancel: async () => {
        run.cancelled = true;
        await ended;
      },
      ended,
    });
  }

  public signOut({ folder }: AccountProgramInput): Promise<SignOutEnd> {
    this.statuses.delete(folder);
    return Promise.resolve({ exitCode: 0 });
  }
}
