import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import type {
  ClaudeCodePort,
  ListedModelsOptions,
  PrintedVersionOptions,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  PrintAnswer,
  PrintRequest,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  MANAGED_MCP_REFUSAL,
  PROBE_ARGS,
  PROBE_END_GRACE_MS,
  PROBE_OUTPUT_LIMIT_BYTES,
  PROBE_OWNER,
  PROBE_REQUEST_IDS,
  PROBE_REQUESTS,
  STRICT_MCP_FLAG,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-control.constants";
import {
  answerOf,
  type ControlAnswer,
  isUnsupported,
  listingOf,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-control.mapper";
import {
  PRINT_END_GRACE_MS,
  PRINT_ENV,
  PRINT_OWNER,
  printArgs,
  UNKNOWN_OPTION,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-print.constants";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  Dialogue,
  OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";

type ProbeOutcome = ProbeAnswer | "managed-mcp";

type PrintOutcome = PrintAnswer | "managed-mcp";

interface PrintRun {
  args: readonly string[];
  request: PrintRequest;
}

interface PrintReading {
  take: (piece: OutputPiece) => void;
  drop: () => void;
  dropped: Promise<PrintOutcome>;
  atExit: (exit: Awaited<Dialogue["exited"]>) => PrintOutcome;
}

interface ProbeRun {
  args: readonly string[];
  timeoutMs: number;
}

interface ProbeReading {
  take: (piece: OutputPiece) => void;
  settled: Promise<ProbeOutcome>;
  atExit: (exit: Awaited<Dialogue["exited"]>) => ProbeOutcome;
}

async function isRunnableFile(path: string): Promise<boolean> {
  try {
    const [found] = await Promise.all([
      stat(path),
      access(path, constants.X_OK),
    ]);
    return found.isFile();
  } catch {
    return false;
  }
}

export class NodeClaudeCodeAdapter implements ClaudeCodePort {
  public readonly label = "Claude";

  public constructor(
    private readonly processes: Pick<
      ProcessService,
      "readOutput" | "openDialogue" | "reap"
    >,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async locate(searchPath: string): Promise<string | null> {
    const candidates = searchPath
      .split(":")
      .filter((folder) => isAbsolute(folder))
      .map((folder) => join(folder, "claude"));
    const runnable = await Promise.all(candidates.map(isRunnableFile));
    return candidates[runnable.indexOf(true)] ?? null;
  }

  public async stamp(executable: string): Promise<string | null> {
    try {
      const { dev, ino, size, mtimeMs } = await stat(executable);
      return [dev, ino, size, mtimeMs].join(":");
    } catch {
      return null;
    }
  }

  public async printedVersion(
    executable: string,
    { signal, timeoutMs }: PrintedVersionOptions,
  ): Promise<string | null> {
    try {
      const { exit, output } = await this.processes.readOutput({
        owner: { kind: "claude-code", id: "version" },
        command: executable,
        args: ["--version"],
        cwd: "/",
        timeoutMs,
        signal,
      });
      if (exit.code !== 0) {
        this.logger.warn("claude --version failed", {
          code: exit.code,
          signal: exit.signal,
          error: exit.error,
        });
        return null;
      }
      return output.trim();
    } catch (error) {
      if (!signal.aborted) {
        this.logger.warn("claude --version could not run", { err: error });
      }
      return null;
    }
  }

  public async listedModels(
    executable: string,
    { timeoutMs }: ListedModelsOptions,
  ): Promise<ProbeAnswer> {
    const first = await this.probe(executable, {
      args: PROBE_ARGS,
      timeoutMs,
    });
    if (first !== "managed-mcp") {
      return first;
    }
    const second = await this.probe(executable, {
      args: PROBE_ARGS.filter((arg) => arg !== STRICT_MCP_FLAG),
      timeoutMs,
    });
    return second === "managed-mcp" ? null : second;
  }

  public async printed(
    executable: string,
    request: PrintRequest,
  ): Promise<PrintAnswer> {
    if (request.signal?.aborted === true) {
      return null;
    }
    const args = printArgs(request);
    const first = await this.print(executable, { args, request });
    if (first !== "managed-mcp") {
      return first;
    }
    if (request.isolated) {
      this.logger.warn("an enterprise MCP config refuses the isolated print");
      return null;
    }
    const second = await this.print(executable, {
      args: args.filter((arg) => arg !== STRICT_MCP_FLAG),
      request,
    });
    return second === "managed-mcp" ? null : second;
  }

  private async print(
    executable: string,
    { args, request }: PrintRun,
  ): Promise<PrintOutcome> {
    const reading = this.printReading(request.maxBytes);
    let dialogue: Dialogue;
    try {
      dialogue = await this.processes.openDialogue({
        owner: PRINT_OWNER,
        command: executable,
        args: [...args],
        cwd: "/",
        env: { ...PRINT_ENV, ...request.env },
        timeoutMs: request.timeoutMs,
        onOutput: reading.take,
      });
    } catch (error) {
      this.logger.warn("the claude print could not start", { err: error });
      return null;
    }
    const stop = (): void => {
      reading.drop();
      void this.processes.reap(dialogue.id);
    };
    if (request.signal?.aborted === true) {
      stop();
      return null;
    }
    request.signal?.addEventListener("abort", stop, { once: true });
    dialogue.write(request.prompt);
    dialogue.end();
    const outcome = await Promise.race([
      reading.dropped,
      dialogue.exited.then(reading.atExit),
    ]);
    request.signal?.removeEventListener("abort", stop);
    this.close(dialogue, PRINT_END_GRACE_MS);
    return outcome;
  }

  private printReading(maxBytes: number): PrintReading {
    const decoders = { out: new TextDecoder(), err: new TextDecoder() };
    const dropped = Promise.withResolvers<PrintOutcome>();
    const read = { bytes: 0, out: "", seen: "", done: false };
    const drop = (): void => {
      read.done = true;
      dropped.resolve(null);
    };
    const take = (piece: OutputPiece): void => {
      if (read.done) {
        return;
      }
      read.bytes += piece.bytes.length;
      if (read.bytes > maxBytes) {
        drop();
        this.logger.warn("the claude print wrote too much output", {
          bytes: read.bytes,
          limit: maxBytes,
        });
        return;
      }
      const text = decoders[piece.stream].decode(piece.bytes, {
        stream: true,
      });
      read.seen += text;
      if (piece.stream === "out") {
        read.out += text;
      }
    };
    const atExit = (exit: Awaited<Dialogue["exited"]>): PrintOutcome => {
      if (read.done) {
        return null;
      }
      read.done = true;
      const text = read.out.trim();
      if (exit.code === 0 && text !== "") {
        return { kind: "answered", text };
      }
      if (read.seen.includes(MANAGED_MCP_REFUSAL)) {
        return "managed-mcp";
      }
      if (exit.code !== 0 && read.seen.includes(UNKNOWN_OPTION)) {
        return { kind: "unsupported" };
      }
      this.logger.warn("the claude print ended without an answer", {
        code: exit.code,
        signal: exit.signal,
        error: exit.error,
      });
      return null;
    };
    return { take, drop, dropped: dropped.promise, atExit };
  }

  private async probe(
    executable: string,
    { args, timeoutMs }: ProbeRun,
  ): Promise<ProbeOutcome> {
    const reading = this.reading();
    let dialogue: Dialogue;
    try {
      dialogue = await this.processes.openDialogue({
        owner: PROBE_OWNER,
        command: executable,
        args: [...args],
        cwd: "/",
        timeoutMs,
        onOutput: reading.take,
      });
    } catch (error) {
      this.logger.warn("the claude model probe could not start", {
        err: error,
      });
      return null;
    }
    dialogue.write(PROBE_REQUESTS);
    const outcome = await Promise.race([
      reading.settled,
      dialogue.exited.then(reading.atExit),
    ]);
    this.close(dialogue, PROBE_END_GRACE_MS);
    return outcome;
  }

  private reading(): ProbeReading {
    const decoders = { out: new TextDecoder(), err: new TextDecoder() };
    const answers = new Map<string, ControlAnswer>();
    const settled = Promise.withResolvers<ProbeOutcome>();
    const read = { bytes: 0, pending: "", seen: "", done: false };
    const settle = (outcome: ProbeOutcome): void => {
      read.done = true;
      settled.resolve(outcome);
    };
    const record = (line: string): void => {
      const answer = answerOf(line);
      if (answer !== null && !answers.has(answer.requestId)) {
        answers.set(answer.requestId, answer);
      }
    };
    const take = (piece: OutputPiece): void => {
      if (read.done) {
        return;
      }
      read.bytes += piece.bytes.length;
      if (read.bytes > PROBE_OUTPUT_LIMIT_BYTES) {
        this.logger.warn("the claude model probe wrote too much output", {
          bytes: read.bytes,
          limit: PROBE_OUTPUT_LIMIT_BYTES,
        });
        settle(null);
        return;
      }
      const text = decoders[piece.stream].decode(piece.bytes, {
        stream: true,
      });
      read.seen += text;
      if (piece.stream === "out") {
        const lines = `${read.pending}${text}`.split("\n");
        read.pending = lines.pop() ?? "";
        lines.forEach(record);
        const outcome = decided(answers);
        if (outcome !== "waiting") {
          settle(outcome);
        }
      }
    };
    const atExit = (exit: Awaited<Dialogue["exited"]>): ProbeOutcome => {
      if (read.done) {
        return null;
      }
      read.done = true;
      record(read.pending);
      const outcome = decided(answers);
      if (outcome !== "waiting") {
        return outcome;
      }
      const listed = answers.get(PROBE_REQUEST_IDS.listModels);
      if (listed?.ok === true) {
        return listingOf({ listModels: listed.response, settings: null });
      }
      if (read.seen.includes(MANAGED_MCP_REFUSAL)) {
        return "managed-mcp";
      }
      this.logger.warn("the claude model probe ended without a model list", {
        code: exit.code,
        signal: exit.signal,
        error: exit.error,
      });
      return null;
    };
    return { take, settled: settled.promise, atExit };
  }

  private close(dialogue: Dialogue, graceMs: number): void {
    dialogue.end();
    const reap = setTimeout(() => {
      void this.processes.reap(dialogue.id);
    }, graceMs);
    reap.unref();
    void dialogue.exited.then(() => {
      clearTimeout(reap);
    });
  }
}

function decided(
  answers: ReadonlyMap<string, ControlAnswer>,
): ProbeOutcome | "waiting" {
  const listed = answers.get(PROBE_REQUEST_IDS.listModels) ?? null;
  if (listed === null) {
    return "waiting";
  }
  if (!listed.ok) {
    return isUnsupported(listed.error) ? "unsupported" : null;
  }
  const settings = answers.get(PROBE_REQUEST_IDS.getSettings) ?? null;
  if (settings === null) {
    return "waiting";
  }
  return listingOf({
    listModels: listed.response,
    settings: settings.ok ? settings.response : null,
  });
}
