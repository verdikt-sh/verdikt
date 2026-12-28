import { CappedOutput } from "@repo/core/libs/process/capped-output";
import { limitedRun } from "@repo/core/libs/process/limited-run";
import { outputLines } from "@repo/core/libs/process/output-lines";
import {
  accountEnvironment,
  SIGN_IN_ENV,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.constants";
import type {
  AccountProgramInput,
  AccountStatus,
  GrokAccountPort,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";
import { whoamiSchema } from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.schema";
import type {
  Dialogue,
  OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";

export interface NodeGrokAccountOptions {
  processes: Pick<ProcessService, "openDialogue" | "reap">;
  timeoutMs: number;
  signInTimeoutMs: number;
}

interface GrokTalk {
  args: string[];
  timeoutMs: number;
  env: Readonly<Record<string, string>>;
  onOutput: (piece: OutputPiece) => void;
}

const UNREADABLE: AccountStatus = { kind: "unreadable" };
const STATUS_BYTES = 64 * 1024;
const SIGN_IN_URL = /https:\/\/\S+/u;

function statusIn(printed: string): AccountStatus {
  let parsed: unknown;
  try {
    parsed = JSON.parse(printed);
  } catch {
    return UNREADABLE;
  }
  const read = whoamiSchema.safeParse(parsed);
  return read.success
    ? {
        kind: "read",
        signedIn: read.data.isAuthenticated,
        email: read.data.userInfo?.email ?? null,
        plan: null,
      }
    : UNREADABLE;
}

export class NodeGrokAccountAdapter implements GrokAccountPort {
  public constructor(private readonly options: NodeGrokAccountOptions) {}

  public async status(input: AccountProgramInput): Promise<AccountStatus> {
    const printed = new CappedOutput(STATUS_BYTES);
    let dialogue: Dialogue;
    try {
      dialogue = await this.talk(input, {
        args: ["whoami", "--format", "json"],
        env: {},
        timeoutMs: this.options.timeoutMs,
        onOutput: ({ stream, bytes }) => {
          if (stream === "out") {
            printed.take(bytes);
          }
        },
      });
    } catch {
      return UNREADABLE;
    }
    dialogue.end();
    const { code } = await dialogue.exited;
    return code === 0 ? statusIn(printed.read().text) : UNREADABLE;
  }

  public async signIn(
    input: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const told = { link: false };
    const dialogue = await this.talk(input, {
      args: ["login"],
      env: SIGN_IN_ENV,
      timeoutMs: this.options.signInTimeoutMs + this.options.timeoutMs,
      onOutput: outputLines("err", (line) => {
        const url = told.link ? null : (SIGN_IN_URL.exec(line)?.[0] ?? null);
        if (url !== null) {
          told.link = true;
          listener.onLink({ url, manualUrl: null, opened: true });
        }
      }),
    });
    dialogue.end();
    return {
      write: () => undefined,
      ...limitedRun(dialogue, {
        timeoutMs: this.options.signInTimeoutMs,
        reap: (id) => this.options.processes.reap(id),
        finish: () => Promise.resolve(),
      }),
    };
  }

  public async signOut(input: AccountProgramInput): Promise<SignOutEnd> {
    const dialogue = await this.talk(input, {
      args: ["logout"],
      env: {},
      timeoutMs: this.options.timeoutMs,
      onOutput: () => undefined,
    });
    dialogue.end();
    return { exitCode: (await dialogue.exited).code };
  }

  private talk(
    { accountId, executable, folder, own }: AccountProgramInput,
    { env, ...talk }: GrokTalk,
  ): Promise<Dialogue> {
    return this.options.processes.openDialogue({
      owner: { kind: "agent-account", id: accountId },
      command: executable,
      cwd: folder,
      env: { ...accountEnvironment({ folder, own }), ...env },
      ...talk,
    });
  }
}
