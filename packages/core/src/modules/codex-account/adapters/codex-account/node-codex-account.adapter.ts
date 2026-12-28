import { limitedRun } from "@repo/core/libs/process/limited-run";
import { lineAnswer } from "@repo/core/libs/process/line-answer";
import { outputLines } from "@repo/core/libs/process/output-lines";
import {
  accountEnvironment,
  WORKLOAD_IDENTITY_MARKS,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.constants";
import {
  isAnswer,
  requestsOf,
  signInEndIn,
  signInUrlIn,
  statusIn,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.mapper";
import type {
  AccountProgramInput,
  AccountStatus,
  CodexAccountPort,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import type {
  Dialogue,
  OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface NodeCodexAccountOptions {
  processes: Pick<ProcessService, "openDialogue" | "reap">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment">;
  timeoutMs: number;
  signInTimeoutMs: number;
}

interface CodexTalk {
  args: string[];
  timeoutMs: number;
  onOutput: (piece: OutputPiece) => void;
}

const UNREADABLE: AccountStatus = { kind: "unreadable" };
const ANSWER_BYTES = 1024 * 1024;

export class NodeCodexAccountAdapter implements CodexAccountPort {
  public constructor(private readonly options: NodeCodexAccountOptions) {}

  public async status(input: AccountProgramInput): Promise<AccountStatus> {
    const { own } = input;
    const outside = own ? null : this.workloadIdentity();
    if (outside !== null) {
      return { kind: "outside-sign-in", by: outside };
    }
    const reading = lineAnswer({
      isAnswer,
      read: (line) => statusIn(line, { own }),
      maxBytes: ANSWER_BYTES,
    });
    let dialogue: Dialogue;
    try {
      dialogue = await this.talk(input, {
        args: ["app-server"],
        timeoutMs: this.options.timeoutMs,
        onOutput: (piece) => {
          reading.take(piece);
        },
      });
    } catch {
      return UNREADABLE;
    }
    dialogue.write(requestsOf("account/read", { refreshToken: false }));
    const answer = await Promise.race([
      reading.settled,
      dialogue.exited.then(() => null),
    ]);
    dialogue.end();
    void this.options.processes.reap(dialogue.id);
    return answer ?? UNREADABLE;
  }

  public async signIn(
    input: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const said = { success: false };
    const over = Promise.withResolvers<void>();
    const take = outputLines("out", (line) => {
      const url = isAnswer(line) ? signInUrlIn(line) : null;
      if (url !== null) {
        listener.onLink({ url, manualUrl: null, opened: false });
      } else if (isAnswer(line)) {
        over.resolve();
      }
      const end = signInEndIn(line);
      if (end !== null) {
        said.success = end.success;
        over.resolve();
      }
    });
    const dialogue = await this.talk(input, {
      args: ["app-server"],
      timeoutMs: this.options.signInTimeoutMs + this.options.timeoutMs,
      onOutput: take,
    });
    const reap = (id: string): Promise<unknown> =>
      this.options.processes.reap(id);
    void over.promise.then(() => {
      dialogue.end();
      return reap(dialogue.id);
    });
    dialogue.write(requestsOf("account/login/start", { type: "chatgpt" }));
    const run = limitedRun(dialogue, {
      timeoutMs: this.options.signInTimeoutMs,
      reap,
      finish: () => Promise.resolve(),
    });
    return {
      write: () => undefined,
      cancel: () => run.cancel(),
      ended: run.ended.then(({ timedOut }) => ({
        exitCode: said.success ? 0 : timedOut ? null : 1,
        timedOut: timedOut && !said.success,
      })),
    };
  }

  public async signOut(input: AccountProgramInput): Promise<SignOutEnd> {
    const dialogue = await this.talk(input, {
      args: ["logout"],
      timeoutMs: this.options.timeoutMs,
      onOutput: () => undefined,
    });
    dialogue.end();
    return { exitCode: (await dialogue.exited).code };
  }

  private talk(
    { accountId, executable, folder, own }: AccountProgramInput,
    talk: CodexTalk,
  ): Promise<Dialogue> {
    return this.options.processes.openDialogue({
      owner: { kind: "agent-account", id: accountId },
      command: executable,
      cwd: folder,
      env: accountEnvironment({ folder, own }),
      ...talk,
    });
  }

  private workloadIdentity(): string | null {
    const env = this.options.shell.agentEnvironment({});
    return (
      WORKLOAD_IDENTITY_MARKS.find((name) => env[name] !== undefined) ?? null
    );
  }
}
