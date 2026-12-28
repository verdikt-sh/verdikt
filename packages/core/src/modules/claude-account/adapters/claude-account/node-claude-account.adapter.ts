import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { limitedRun } from "@repo/core/libs/process/limited-run";
import {
  accountArgs,
  accountEnvironment,
  LINK_RECORDER_FILE,
  LINK_RECORDER_SCRIPT,
  MANUAL_URL,
  SIGN_IN_LINK_FILE_ENV,
  SIGN_IN_LINK_POLL_MS,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.constants";
import type {
  AccountStatus,
  AccountProgramInput,
  ClaudeAccountPort,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import {
  authStatusSchema,
  type PrintedStatus,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.schema";
import type {
  Dialogue,
  OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";

const STATUS_ARGS = ["auth", "status", "--json"];
const SIGN_IN_ARGS = ["auth", "login"];
const SIGN_OUT_ARGS = ["auth", "logout"];
const UNREADABLE: AccountStatus = { kind: "unreadable" };
const OUTSIDE_METHODS: ReadonlySet<string> = new Set([
  "api_key_helper",
  "oauth_token",
  "third_party",
]);
const PRIVATE_MODE = 0o700;

export interface NodeClaudeAccountOptions {
  signInFolder: string;
  timeoutMs: number;
  signInTimeoutMs: number;
  linkWaitMs: number;
}

interface LinksSeen {
  url: string | null;
  manualUrl: string | null;
  pending: string;
  sent: boolean;
  over: boolean;
}

interface LinkWatch {
  take: (piece: OutputPiece) => void;
  finish: () => Promise<void>;
}

async function firstLineOf(file: string): Promise<string | null> {
  const text = await readFile(file, "utf8").catch(() => "");
  const line = text.split("\n")[0]?.trim() ?? "";
  return line === "" ? null : line;
}

function watchLinks(
  listener: SignInListener,
  { linkFile, linkWaitMs }: { linkFile: string; linkWaitMs: number },
): LinkWatch {
  const decoder = new TextDecoder();
  const seen: LinksSeen = {
    url: null,
    manualUrl: null,
    pending: "",
    sent: false,
    over: false,
  };
  let wait: NodeJS.Timeout | null = null;
  const send = (): void => {
    const url = seen.url ?? seen.manualUrl;
    if (seen.sent || url === null) {
      return;
    }
    seen.sent = true;
    listener.onLink({ url, manualUrl: seen.manualUrl, opened: false });
  };
  const consider = (): void => {
    if (seen.url !== null && seen.manualUrl !== null) {
      send();
    } else if (wait === null && (seen.url ?? seen.manualUrl) !== null) {
      wait = setTimeout(send, linkWaitMs);
    }
  };
  const noteUrl = (url: string | null): void => {
    seen.url ??= url;
  };
  const poll = async (): Promise<void> => {
    noteUrl(await firstLineOf(linkFile));
    if (!seen.over) {
      consider();
    }
  };
  const polling = setInterval(() => {
    void poll();
  }, SIGN_IN_LINK_POLL_MS);
  return {
    take: (piece) => {
      if (piece.stream !== "out" || seen.manualUrl !== null) {
        return;
      }
      seen.pending += decoder.decode(piece.bytes, { stream: true });
      const lines = seen.pending.split("\n");
      seen.pending = lines.pop() ?? "";
      seen.manualUrl =
        lines.map((line) => MANUAL_URL.exec(line)?.[0]).find(Boolean) ?? null;
      consider();
    },
    finish: async () => {
      clearInterval(polling);
      if (wait !== null) {
        clearTimeout(wait);
      }
      seen.over = true;
      noteUrl(await firstLineOf(linkFile));
      send();
      await rm(linkFile, { force: true });
    },
  };
}

function outsideSignInOf({
  authMethod,
  apiKeySource,
}: PrintedStatus): string | null {
  if (OUTSIDE_METHODS.has(authMethod ?? "")) {
    return authMethod ?? null;
  }
  return apiKeySource === "ANTHROPIC_API_KEY" ? apiKeySource : null;
}

function statusIn(printed: string, { own }: { own: boolean }): AccountStatus {
  let parsed: unknown;
  try {
    parsed = JSON.parse(printed);
  } catch {
    return UNREADABLE;
  }
  const read = authStatusSchema.safeParse(parsed);
  if (!read.success) {
    return UNREADABLE;
  }
  const outside = own ? null : outsideSignInOf(read.data);
  if (outside !== null) {
    return { kind: "outside-sign-in", by: outside };
  }
  return {
    kind: "read",
    signedIn: read.data.loggedIn,
    email: read.data.email ?? null,
    plan: read.data.subscriptionType ?? null,
  };
}

export class NodeClaudeAccountAdapter implements ClaudeAccountPort {
  private recorder: Promise<string> | null = null;

  public constructor(
    private readonly processes: Pick<ProcessService, "openDialogue" | "reap">,
    private readonly options: NodeClaudeAccountOptions,
  ) {}

  public async status({
    accountId,
    executable,
    folder,
    own,
  }: AccountProgramInput): Promise<AccountStatus> {
    const env = accountEnvironment({ folder, own });
    const decoder = new TextDecoder();
    const read = { out: "" };
    const take = (piece: OutputPiece): void => {
      if (piece.stream === "out") {
        read.out += decoder.decode(piece.bytes, { stream: true });
      }
    };
    let dialogue: Dialogue;
    try {
      dialogue = await this.processes.openDialogue({
        owner: { kind: "agent-account", id: accountId },
        command: executable,
        args: accountArgs(env, STATUS_ARGS),
        cwd: folder,
        env,
        timeoutMs: this.options.timeoutMs,
        onOutput: take,
      });
    } catch {
      return UNREADABLE;
    }
    dialogue.end();
    const exit = await dialogue.exited;
    return exit.signal === null && exit.error === null
      ? statusIn(read.out, { own })
      : UNREADABLE;
  }

  public async signIn(
    { accountId, executable, folder, own }: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun> {
    const env = accountEnvironment({ folder, own });
    const recorder = await this.recorderPath();
    const linkFile = join(this.options.signInFolder, `${randomUUID()}.link`);
    const links = watchLinks(listener, {
      linkFile,
      linkWaitMs: this.options.linkWaitMs,
    });
    let dialogue: Dialogue;
    try {
      dialogue = await this.processes.openDialogue({
        owner: { kind: "agent-account", id: accountId },
        command: executable,
        args: accountArgs(env, SIGN_IN_ARGS),
        cwd: folder,
        env: {
          ...env,
          BROWSER: recorder,
          [SIGN_IN_LINK_FILE_ENV]: linkFile,
        },
        timeoutMs: this.options.signInTimeoutMs + this.options.timeoutMs,
        onOutput: links.take,
      });
    } catch (error) {
      await links.finish();
      throw error;
    }
    const opened = dialogue;
    return {
      ...limitedRun(opened, {
        timeoutMs: this.options.signInTimeoutMs,
        reap: (id) => this.processes.reap(id),
        finish: links.finish,
      }),
      write: (code) => {
        opened.write(`${code}\n`);
      },
    };
  }

  public async signOut({
    accountId,
    executable,
    folder,
    own,
  }: AccountProgramInput): Promise<SignOutEnd> {
    const env = accountEnvironment({ folder, own });
    const dialogue = await this.processes.openDialogue({
      owner: { kind: "agent-account", id: accountId },
      command: executable,
      args: accountArgs(env, SIGN_OUT_ARGS),
      cwd: folder,
      env,
      timeoutMs: this.options.timeoutMs,
      onOutput: () => undefined,
    });
    dialogue.end();
    const exit = await dialogue.exited;
    return { exitCode: exit.code };
  }

  private recorderPath(): Promise<string> {
    this.recorder ??= this.writeRecorder().catch((error: unknown) => {
      this.recorder = null;
      throw error;
    });
    return this.recorder;
  }

  private async writeRecorder(): Promise<string> {
    const { signInFolder } = this.options;
    await mkdir(signInFolder, { recursive: true, mode: PRIVATE_MODE });
    const recorder = join(signInFolder, LINK_RECORDER_FILE);
    await writeFile(recorder, LINK_RECORDER_SCRIPT, { mode: PRIVATE_MODE });
    await chmod(recorder, PRIVATE_MODE);
    return recorder;
  }
}
