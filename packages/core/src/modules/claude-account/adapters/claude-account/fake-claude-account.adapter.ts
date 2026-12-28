import { SIGN_IN_TIMEOUT_MS } from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.constants";
import type {
  AccountStatus,
  AccountProgramInput,
  ClaudeAccountPort,
  SignInEnd,
  SignInLink,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";

export interface FakeSignInScript {
  link: SignInLink | null;
  code: string | null;
  exitCode: number;
  hangs: boolean;
  signsIn: boolean;
  email: string | null;
  plan: string | null;
}

export interface FakeClaudeAccountOptions {
  signInTimeoutMs: number;
}

export const FAKE_SIGN_IN_CODE = "fake-sign-in-code";

const FAKE_SIGN_IN: FakeSignInScript = {
  link: {
    url: "https://claude.com/cai/oauth/authorize?code=true&state=fake",
    manualUrl: "https://claude.ai/oauth/authorize?fake",
    opened: false,
  },
  code: FAKE_SIGN_IN_CODE,
  exitCode: 0,
  hangs: false,
  signsIn: true,
  email: "test@verdikt.invalid",
  plan: "max",
};

const SIGNED_OUT: AccountStatus = {
  kind: "read",
  signedIn: false,
  email: null,
  plan: null,
};

export class FakeClaudeAccountAdapter implements ClaudeAccountPort {
  public readonly asked: AccountProgramInput[] = [];
  public readonly signIns: AccountProgramInput[] = [];
  public readonly written: string[] = [];
  public readonly signOuts: AccountProgramInput[] = [];

  private readonly answers = new Map<string, AccountStatus>();
  private readonly scripts = new Map<string, FakeSignInScript>();
  private readonly signOutExits = new Map<string, number>();
  private refusal: Error | null = null;
  private statusPause: {
    reached: PromiseWithResolvers<void>;
    release: Promise<void>;
  } | null = null;

  public constructor(
    private readonly options: FakeClaudeAccountOptions = {
      signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
    },
  ) {}

  public answer(folder: string, status: AccountStatus): void {
    this.answers.set(folder, status);
  }

  public script(folder: string, script: Partial<FakeSignInScript>): void {
    this.scripts.set(folder, { ...FAKE_SIGN_IN, ...script });
  }

  public failSignOut(folder: string, exitCode: number): void {
    this.signOutExits.set(folder, exitCode);
  }

  public refuseSignIn(error: Error | null): void {
    this.refusal = error;
  }

  public pauseNextStatus(release: Promise<void>): Promise<void> {
    const reached = Promise.withResolvers<void>();
    this.statusPause = { reached, release };
    return reached.promise;
  }

  public async status(input: AccountProgramInput): Promise<AccountStatus> {
    this.asked.push(input);
    const pause = this.statusPause;
    if (pause !== null) {
      this.statusPause = null;
      pause.reached.resolve();
      await pause.release;
    }
    return this.answers.get(input.folder) ?? SIGNED_OUT;
  }

  public signIn(
    input: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun> {
    if (this.refusal !== null) {
      return Promise.reject(this.refusal);
    }
    this.signIns.push(input);
    const script = this.scripts.get(input.folder) ?? FAKE_SIGN_IN;
    const ended = Promise.withResolvers<SignInEnd>();
    const run = { over: false };
    const end = (exitCode: number | null, timedOut: boolean): void => {
      if (run.over) {
        return;
      }
      run.over = true;
      clearTimeout(timer);
      if (exitCode === 0 && script.signsIn) {
        this.answer(input.folder, {
          kind: "read",
          signedIn: true,
          email: script.email,
          plan: script.plan,
        });
      }
      ended.resolve({ exitCode, timedOut });
    };
    const timer = setTimeout(() => {
      end(null, true);
    }, this.options.signInTimeoutMs);
    queueMicrotask(() => {
      if (script.link !== null) {
        listener.onLink(script.link);
      }
      if (!script.hangs && script.code === null) {
        end(script.exitCode, false);
      }
    });
    return Promise.resolve({
      write: (code: string): void => {
        this.written.push(code);
        if (!script.hangs && script.code !== null) {
          end(code === script.code ? script.exitCode : 1, false);
        }
      },
      cancel: (): Promise<void> => {
        end(null, false);
        return ended.promise.then(() => undefined);
      },
      ended: ended.promise,
    });
  }

  public signOut(input: AccountProgramInput): Promise<SignOutEnd> {
    this.signOuts.push(input);
    const exitCode = this.signOutExits.get(input.folder) ?? 0;
    if (exitCode === 0) {
      this.answers.delete(input.folder);
    }
    return Promise.resolve({ exitCode });
  }
}
