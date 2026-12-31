import type { ClientDoor, DoorOutcome } from "@repo/cli/command-door";
import { HostDoor } from "@repo/cli/host-door";
import { MailboxDoor } from "@repo/cli/mailbox-door";
import { SessionDoor } from "@repo/cli/session-door";
import { gestureOf } from "@repo/cli/session-gesture";
import {
  CommandCompletion,
  isCompletionShell,
} from "@repo/host/command/command-completion";
import { COMMAND_EXIT, isCommandExit } from "@repo/host/command/command-exit";
import {
  COMMAND_PROTOCOL,
  type CommandFrame,
  type CommandRequest,
  REQUEST_MAX_BYTES,
} from "@repo/host/command/command-frames";
import { CommandHelp, unknownIn } from "@repo/host/command/command-help";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import {
  asksJson,
  COMMAND_NAME,
  commandFirst,
  type CommandErrorInput,
  type CommandVoice,
  drawnText,
  errorText,
  jsonText,
} from "@repo/host/command/command-voice";

export interface ClientEnvironmentInput {
  readonly VERDIKT_COMMAND?: string | undefined;
  readonly VERDIKT_COMMAND_ANSWERS?: string | undefined;
  readonly VERDIKT_COMMAND_APP?: string | undefined;
  readonly VERDIKT_COMMAND_HOME?: string | undefined;
  readonly VERDIKT_COMMAND_NAME?: string | undefined;
  readonly VERDIKT_COMMAND_REQUESTS?: string | undefined;
  readonly VERDIKT_HOOK_URL?: string | undefined;
  readonly VERDIKT_HOOK_TOKEN?: string | undefined;
}

export interface SessionGesture {
  readonly command: string;
  readonly argv: readonly string[];
  readonly captured: boolean;
}

export interface GestureRan {
  readonly exit: number;
  readonly said: string;
}

export interface CommandWorld {
  readonly argv: readonly string[];
  readonly env: ClientEnvironmentInput;
  readonly cwd: string;
  readonly pid: number;
  readonly width: number | null;
  readonly tty: boolean;
  readonly signal: AbortSignal;
  readonly stdin: () => Promise<string | null>;
  readonly version: () => Promise<string | null>;
  readonly out: (written: string | Uint8Array) => void;
  readonly err: (text: string) => void;
  readonly confirm: (text: string) => Promise<string | null>;
  readonly hidden: (text: string) => Promise<string | null>;
  readonly openApp: (app: string) => Promise<boolean>;
  readonly pause: (ms: number) => Promise<void>;
  readonly runGesture: (gesture: SessionGesture) => Promise<GestureRan>;
}

type Said = Pick<CommandErrorInput, "code" | "message" | "help">;

const NOT_OPEN: Said = {
  code: "COMMAND.NOT_OPEN",
  message: "Verdikt is not open.",
  help: "verdikt app open",
};
const CUT: Said = {
  code: "COMMAND.CLOSED",
  message:
    "Verdikt closed before it answered. Look in the app whether this was done.",
  help: null,
};
const NO_HOME: Said = {
  code: "COMMAND.NO_APP",
  message:
    "This verdikt command does not know its app. Install it again from the settings of Verdikt.",
  help: null,
};
const FROM_SOURCE: Said = {
  code: "COMMAND.NOT_OPENED",
  message:
    "This Verdikt runs from its source: start it the way you started it before.",
  help: null,
};
const NOT_OPENED: Said = {
  code: "COMMAND.NOT_OPENED",
  message: "Verdikt did not open. Open it by hand.",
  help: null,
};
const TOO_LARGE: Said = {
  code: "COMMAND.TOO_LARGE",
  message: "This is too much text for one command: it takes 1 MB at most.",
  help: null,
};
const VERSION_WORDS: ReadonlySet<string> = new Set(["--version", "-v"]);
const ASKED_AGAIN_MS = 250;
const OPENS_WITHIN_MS = 60_000;

function opensApp([noun, verb]: readonly string[]): boolean {
  return noun === "app" && verb === "open";
}

function readsInput(argv: readonly string[]): boolean {
  const end = argv.indexOf("--");
  return (end === -1 ? COMMAND_TREE.ownWords(argv) : argv.slice(0, end)).some(
    (word) => word === "-" || word === "--stdin",
  );
}

export class CommandClient {
  private readonly help = new CommandHelp(COMMAND_TREE);
  private readonly argv: readonly string[];
  private readonly voice: CommandVoice;
  private exit: number | null = null;

  public constructor(private readonly world: CommandWorld) {
    const [first = "", ...rest] = world.argv;
    this.argv = commandFirst(
      VERSION_WORDS.has(first) ? ["version", ...rest] : world.argv,
    );
    this.voice = {
      json: asksJson(this.argv),
      name: this.nameTyped(),
      width: world.width,
    };
  }

  public async run(): Promise<number> {
    const { env, signal } = this.world;
    const { argv } = this;
    const known = this.known();
    if (known !== null) {
      return known;
    }
    const command = env.VERDIKT_COMMAND ?? "";
    const gesture =
      command === "" || this.mailbox() !== null ? null : gestureOf(argv);
    if (gesture !== null) {
      return this.gestured(command, gesture);
    }
    const door = this.door();
    if (door === null) {
      return this.failed(NO_HOME, COMMAND_EXIT.notOpen);
    }
    const request = await this.request();
    if (Buffer.byteLength(JSON.stringify(request)) > REQUEST_MAX_BYTES) {
      return this.failed(TOO_LARGE, COMMAND_EXIT.mistyped);
    }
    const call = (): Promise<DoorOutcome> =>
      door.call({ request, signal, heard: (frame) => this.heard(frame) });
    const outcome = await call();
    if (
      outcome.kind === "closed" &&
      opensApp(argv) &&
      (env.VERDIKT_HOOK_URL ?? "") === "" &&
      !signal.aborted
    ) {
      return this.openThen(call);
    }
    if (signal.aborted) {
      return COMMAND_EXIT.interrupted;
    }
    return outcome.kind === "closed" && argv[0] === "version"
      ? this.versionWhenClosed()
      : this.exitOf(outcome);
  }

  private nameTyped(): string {
    const { VERDIKT_COMMAND_NAME: name = "", VERDIKT_HOOK_URL: url = "" } =
      this.world.env;
    return name === "" || url !== "" ? COMMAND_NAME : name;
  }

  private async gestured(
    command: string,
    argv: readonly string[],
  ): Promise<number> {
    const { json } = this.voice;
    const { exit, said } = await this.world.runGesture({
      command,
      argv,
      captured: json,
    });
    const message = said.trim();
    if (!json) {
      return exit;
    }
    if (exit === COMMAND_EXIT.done) {
      this.world.out(`${jsonText({ message })}\n`);
      return exit;
    }
    return this.failed({ code: "COMMAND.FAILED", message, help: null }, exit);
  }

  private failed(said: Said, exit: number): number {
    this.world.err(`${errorText(said, this.voice)}\n`);
    return exit;
  }

  private known(): number | null {
    const { argv, voice } = this;
    const asked = this.help.wordsAsked(argv);
    if (asked !== null) {
      const page = this.help.pageOf(asked);
      const { text, found, commands } = page;
      if (!found && voice.json) {
        return this.failed(unknownIn(page), COMMAND_EXIT.mistyped);
      }
      this.printed({
        data: { commands: commands.map(({ card }) => card) },
        text: drawnText(text, voice),
      });
      return found ? COMMAND_EXIT.done : COMMAND_EXIT.mistyped;
    }
    const [noun, shell = "", ...more] = argv;
    if (
      noun !== "completion" ||
      !isCompletionShell(shell) ||
      more.some((word) => word !== "--json")
    ) {
      return null;
    }
    const script = new CommandCompletion(COMMAND_TREE).scriptOf(shell);
    this.printed({ data: { shell, script }, text: script });
    return COMMAND_EXIT.done;
  }

  private printed({ data, text }: { data: unknown; text: string }): void {
    this.world.out(`${this.voice.json ? jsonText(data) : text}\n`);
  }

  private async versionWhenClosed(): Promise<number> {
    const version = await this.world.version();
    if (version === null) {
      return this.failed(NOT_OPEN, COMMAND_EXIT.notOpen);
    }
    this.printed({
      data: { version, open: false },
      text: `version  ${version}\nVerdikt is not open.`,
    });
    return COMMAND_EXIT.done;
  }

  private async openThen(call: () => Promise<DoorOutcome>): Promise<number> {
    const { env, signal, openApp, pause } = this.world;
    const app = env.VERDIKT_COMMAND_APP ?? "";
    if (app === "") {
      return this.failed(FROM_SOURCE, COMMAND_EXIT.notOpen);
    }
    if (!(await openApp(app))) {
      return this.failed(NOT_OPENED, COMMAND_EXIT.notOpen);
    }
    for (let waited = 0; waited < OPENS_WITHIN_MS; waited += ASKED_AGAIN_MS) {
      await pause(ASKED_AGAIN_MS);
      if (signal.aborted) {
        return COMMAND_EXIT.interrupted;
      }
      const outcome = await call();
      if (outcome.kind !== "closed") {
        return this.exitOf(outcome);
      }
    }
    return this.failed(NOT_OPENED, COMMAND_EXIT.notOpen);
  }

  private mailbox(): ClientDoor | null {
    const {
      VERDIKT_COMMAND_REQUESTS: requestsFolder = "",
      VERDIKT_COMMAND_ANSWERS: answersFolder = "",
    } = this.world.env;
    return requestsFolder === "" || answersFolder === ""
      ? null
      : new MailboxDoor({ requestsFolder, answersFolder, takenWithinMs: null });
  }

  private door(): ClientDoor | null {
    const {
      VERDIKT_HOOK_URL: url = "",
      VERDIKT_HOOK_TOKEN: token = "",
      VERDIKT_COMMAND_HOME: home = "",
    } = this.world.env;
    const mailbox = this.mailbox();
    if (mailbox !== null) {
      return mailbox;
    }
    if (url !== "" && token !== "") {
      return new SessionDoor({ url, token });
    }
    return home === "" ? null : new HostDoor(home);
  }

  private async request(): Promise<CommandRequest> {
    const { cwd, pid, width, tty, stdin } = this.world;
    const { argv } = this;
    return {
      v: COMMAND_PROTOCOL,
      token: null,
      argv,
      cwd,
      pid,
      width,
      tty,
      name: this.voice.name,
      stdin: readsInput(argv) ? await stdin() : null,
    };
  }

  private async heard(frame: CommandFrame): Promise<string | null> {
    if (frame.kind === "exit") {
      this.exit = frame.code;
    } else if (frame.kind === "out") {
      this.world.out(frame.text === "" ? "" : `${frame.text}\n`);
    } else if (frame.kind === "bytes") {
      this.world.out(Buffer.from(frame.base64, "base64"));
    } else if (frame.kind === "err") {
      this.world.err(`${frame.text}\n`);
    } else if (frame.kind === "confirm") {
      return this.world.confirm(frame.text);
    } else {
      return this.world.hidden(frame.text);
    }
    return null;
  }

  private exitOf(outcome: DoorOutcome): number {
    if (outcome.kind === "ended" && isCommandExit(this.exit)) {
      return this.exit;
    }
    if (outcome.kind === "refused") {
      return this.failed(
        { code: "COMMAND.SESSION_ENDED", message: outcome.text, help: null },
        COMMAND_EXIT.refused,
      );
    }
    return this.failed(
      outcome.kind === "closed" ? NOT_OPEN : CUT,
      COMMAND_EXIT.notOpen,
    );
  }
}
