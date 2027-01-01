import type {
  ProcessRow,
  ProcessSignal,
  SignalOutcome,
  SignalTarget,
} from "@repo/core/libs/process/process-tree";
import type {
  CapturingProcess,
  DialogueProcess,
  OutputPiece,
  ProcessDetails,
  ProcessExit,
  ProcessPort,
  ReadingProcess,
  SpawnCapturingInput,
  SpawnDialogueInput,
  SpawnedProcess,
  SpawnFollowingInput,
  SpawnInput,
  SpawnReadingInput,
} from "@repo/core/modules/process/adapters/process/process.port";

type CommandLine = Pick<SpawnInput, "command" | "args">;

interface CannedRunInput {
  code?: number;
  output?: string | ((input: string) => string);
  stderr?: string;
}

interface CannedFollowInput {
  pieces: CannedPiece[] | ((input: string) => CannedPiece[]);
  code: number;
}

interface CannedDialogueInput {
  reply: (line: string) => readonly CannedPiece[];
  code: number;
  exitsOnEnd: boolean;
}

interface CannedPiece {
  stream: OutputPiece["stream"];
  text: string;
}

interface CannedRun {
  code: number;
  output: (input: Uint8Array) => Uint8Array;
  stderr: Uint8Array;
}

const encoder = new TextEncoder();

const FIRST_FAKE_PID = 5000;
const FAKE_SELF_PID = 4242;

function commandLine({ command, args }: CommandLine): string {
  return JSON.stringify([command, ...args]);
}

export class FakeProcessAdapter implements ProcessPort {
  public readonly rows: ProcessRow[] = [
    {
      pid: FAKE_SELF_PID,
      ppid: 1,
      pgid: FAKE_SELF_PID,
      startedAtSeconds: 1,
      isZombie: false,
    },
  ];
  public readonly signals: { target: SignalTarget; signal: ProcessSignal }[] =
    [];
  public readonly spawned: SpawnInput[] = [];
  public readonly details = new Map<number, ProcessDetails>();
  public readonly stubborn = new Set<number>();
  public readonly unkillable = new Set<number>();
  public readonly notDirectories = new Set<string>();
  public tableFailure: string | null = null;
  public bootTime = 1000;
  public now = 2000;
  private nextPid = FIRST_FAKE_PID;
  private readonly answers = new Map<string, string>();
  private readonly cannedRuns = new Map<string, CannedRun>();
  private readonly cannedFollows = new Map<string, CannedFollowInput>();
  private readonly cannedDialogues = new Map<string, CannedDialogueInput>();
  private readonly inputs = new Map<number, string[]>();
  private readonly followers = new Map<number, (piece: OutputPiece) => void>();
  private readonly exits = new Map<number, (exit: ProcessExit) => void>();

  public spawn(input: SpawnInput): Promise<SpawnedProcess> {
    const pid = this.nextPid;
    this.nextPid += 1;
    this.spawned.push(input);
    this.addRow({ pid, ppid: FAKE_SELF_PID, pgid: pid });
    const exited = new Promise<ProcessExit>((resolve) => {
      this.exits.set(pid, resolve);
    });
    return Promise.resolve({ pid, exited });
  }

  public async spawnReading(input: SpawnReadingInput): Promise<ReadingProcess> {
    const started = await this.spawn(input);
    const answer = this.answers.get(commandLine(input)) ?? null;
    const output = started.exited.then(() =>
      answer === null ? "" : answer.slice(0, input.maxBytes),
    );
    if (answer !== null) {
      queueMicrotask(() => {
        this.exit(started.pid, { code: 0, signal: null, error: null });
      });
    }
    return { ...started, output };
  }

  public answer(command: CommandLine, output: string): void {
    this.answers.set(commandLine(command), output);
  }

  public async spawnCapturing(
    input: SpawnCapturingInput,
  ): Promise<CapturingProcess> {
    const started = await this.spawn(input);
    const canned = this.cannedRuns.get(commandLine(input)) ?? null;
    const output = started.exited.then(() => {
      const written =
        canned?.output(input.input ?? new Uint8Array()) ?? new Uint8Array();
      const stderr = canned?.stderr ?? new Uint8Array();
      return {
        output: written.slice(0, input.maxBytes),
        stderr: stderr.slice(0, input.maxBytes),
        truncated:
          written.length > input.maxBytes || stderr.length > input.maxBytes,
      };
    });
    if (canned !== null) {
      queueMicrotask(() => {
        input.onStderr?.(canned.stderr);
        this.exit(started.pid, {
          code: canned.code,
          signal: null,
          error: null,
        });
      });
    }
    return { ...started, output };
  }

  public answerRun(command: CommandLine, canned: CannedRunInput): void {
    this.cannedRuns.set(commandLine(command), {
      code: canned.code ?? 0,
      output: (input) => {
        const output = canned.output ?? "";
        return encoder.encode(
          typeof output === "string"
            ? output
            : output(new TextDecoder().decode(input)),
        );
      },
      stderr: encoder.encode(canned.stderr ?? ""),
    });
  }

  public async spawnFollowing(
    input: SpawnFollowingInput,
  ): Promise<SpawnedProcess> {
    const started = await this.spawn(input);
    this.followers.set(started.pid, input.onOutput);
    if (input.input !== undefined) {
      this.inputs.set(started.pid, [input.input]);
    }
    const exited = started.exited.then((exit) => {
      this.followers.delete(started.pid);
      return exit;
    });
    const canned = this.cannedFollows.get(commandLine(input)) ?? null;
    if (canned !== null) {
      queueMicrotask(() => {
        const pieces =
          typeof canned.pieces === "function"
            ? canned.pieces(input.input ?? "")
            : canned.pieces;
        for (const piece of pieces) {
          this.write(started.pid, piece);
        }
        this.exit(started.pid, {
          code: canned.code,
          signal: null,
          error: null,
        });
      });
    }
    return { pid: started.pid, exited };
  }

  public answerFollowed(command: CommandLine, canned: CannedFollowInput): void {
    this.cannedFollows.set(commandLine(command), canned);
  }

  public async spawnDialogue(
    input: SpawnDialogueInput,
  ): Promise<DialogueProcess> {
    const started = await this.spawnFollowing(input);
    const { pid } = started;
    const canned = this.cannedDialogues.get(commandLine(input)) ?? null;
    const written: string[] = [];
    this.inputs.set(pid, written);
    const pending = { text: "" };
    return {
      ...started,
      write: (text) => {
        if (!this.exits.has(pid)) {
          return;
        }
        written.push(text);
        const lines = `${pending.text}${text}`.split("\n");
        pending.text = lines.pop() ?? "";
        if (canned !== null) {
          this.reply(
            pid,
            lines.flatMap((line) => canned.reply(line)),
          );
        }
      },
      end: () => {
        if (canned?.exitsOnEnd === true) {
          queueMicrotask(() => {
            this.exit(pid, { code: canned.code, signal: null, error: null });
          });
        }
      },
    };
  }

  public answerDialogue(
    command: CommandLine,
    canned: CannedDialogueInput,
  ): void {
    this.cannedDialogues.set(commandLine(command), canned);
  }

  public written(pid: number): readonly string[] {
    return this.inputs.get(pid) ?? [];
  }

  public write(
    pid: number,
    piece: { stream: OutputPiece["stream"]; text: string },
  ): void {
    this.followers.get(pid)?.({
      stream: piece.stream,
      bytes: encoder.encode(piece.text),
    });
  }

  public readTable(): Promise<ProcessRow[]> {
    return this.tableFailure === null
      ? Promise.resolve([...this.rows])
      : Promise.reject(new Error(this.tableFailure));
  }

  public signal(target: SignalTarget, signal: ProcessSignal): SignalOutcome {
    this.signals.push({ target, signal });
    const hit = this.rows.filter((row) =>
      "pid" in target ? row.pid === target.pid : row.pgid === target.pgid,
    );
    if (hit.length === 0) {
      return "gone";
    }
    for (const row of hit) {
      if (this.unkillable.has(row.pid)) {
        continue;
      }
      if (signal === "SIGKILL" || !this.stubborn.has(row.pid)) {
        this.exit(row.pid, { code: null, signal, error: null });
      }
    }
    return "sent";
  }

  public inspect(pid: number): ProcessDetails {
    return this.details.get(pid) ?? { command: null, cwd: null, marker: null };
  }

  public peerOf(): Promise<number | null> {
    return Promise.resolve(null);
  }

  public isDirectory(path: string): Promise<boolean> {
    return Promise.resolve(!this.notDirectories.has(path));
  }

  public selfPid(): number {
    return FAKE_SELF_PID;
  }

  public bootTimeSeconds(): number {
    return this.bootTime;
  }

  public nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }

  public addRow(input: {
    pid: number;
    ppid?: number;
    pgid?: number;
    startedAtSeconds?: number;
  }): ProcessRow {
    const row = {
      pid: input.pid,
      ppid: input.ppid ?? 1,
      pgid: input.pgid ?? input.pid,
      startedAtSeconds: input.startedAtSeconds ?? this.now,
      isZombie: false,
    };
    this.rows.push(row);
    return row;
  }

  public exit(pid: number, exit: ProcessExit): void {
    this.remove(pid);
    this.exits.get(pid)?.(exit);
    this.exits.delete(pid);
  }

  public remove(pid: number): void {
    const index = this.rows.findIndex((row) => row.pid === pid);
    if (index !== -1) {
      this.rows.splice(index, 1);
    }
  }

  private reply(pid: number, pieces: readonly CannedPiece[]): void {
    queueMicrotask(() => {
      for (const piece of pieces) {
        this.write(pid, piece);
      }
    });
  }
}
