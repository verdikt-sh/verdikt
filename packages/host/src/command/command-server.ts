import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { Actor } from "@repo/host/command/actor";
import type { AppRequests } from "@repo/host/command/app-calls";
import { CommandAsking } from "@repo/host/command/command-asking";
import type { CommandDoor } from "@repo/host/command/command-door";
import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import { failureOf, isLeaving } from "@repo/host/command/command-failure";
import type { CommandRequest } from "@repo/host/command/command-frames";
import { cannotBeUndone, CommandGate } from "@repo/host/command/command-gate";
import { CommandHelp, unknownIn } from "@repo/host/command/command-help";
import {
  CommandLimits,
  type CommandSeat,
} from "@repo/host/command/command-limits";
import {
  previewData,
  previewText,
  lastingOf,
  questionWords,
  titlesOf,
} from "@repo/host/command/command-output";
import { ownPlaceOf } from "@repo/host/command/command-place";
import type {
  AnyRunner,
  CommandOutput,
  PlannedCall,
  WatchedPlan,
  WorkPlan,
} from "@repo/host/command/command-plan";
import {
  closedRefusal,
  CommandRefusal,
  mistyped,
} from "@repo/host/command/command-refusal";
import {
  abortOf,
  type Judged,
  type Serving,
  textOf,
} from "@repo/host/command/command-serving";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { mustBeNamed, usageOf } from "@repo/host/command/command-usage";
import {
  asksJson,
  commandFirst,
  type CommandVoice,
  errorText,
  noteText,
} from "@repo/host/command/command-voice";
import {
  type CommandLine,
  CommandLineReader,
  missingWord,
} from "@repo/host/command/command-words";
import { CommandWorker } from "@repo/host/command/command-worker";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  type CommandSpaces,
  SpaceBoundary,
} from "@repo/host/command/space-boundary";
import { answeredByTools, toolWordsOf } from "@repo/host/command/tool-command";
import type { HostRouter, HostServices } from "@repo/host/rpc/host.router";

export interface CommandServerTimings {
  readonly answerWaitMs: number;
  readonly agentTimeoutMs: number;
}

export const DEFAULT_COMMAND_TIMINGS: CommandServerTimings = {
  answerWaitMs: 90_000,
  agentTimeoutMs: 100_000,
};

export interface CommandServerInput {
  readonly router: HostRouter;
  readonly services: HostServices;
  readonly app: AppRequests;
  readonly runnerOf: (name: string) => AnyRunner | null;
  readonly logger: Pick<LoggerPort, "debug" | "info" | "error">;
  readonly stopping: AbortSignal;
  readonly spaces: CommandSpaces;
  readonly timings?: CommandServerTimings;
}

interface Confirmation {
  readonly ask: string;
  readonly refused: string;
  readonly help: string;
}

const YES: ReadonlySet<string> = new Set(["y", "yes"]);

function voiceOf({ argv, name, width }: CommandRequest): CommandVoice {
  return { json: asksJson(argv), name, width };
}

function refuseGuess({ entry, ownObject, given }: CommandLine, actor: Actor) {
  if (ownObject === null) {
    return;
  }
  const place = ownPlaceOf(actor);
  const own = ownObject === "task" ? place.taskId : place.sessionId;
  if (mustBeNamed(entry.card)) {
    throw mistyped(
      [
        `Name the ${ownObject}: "${entry.name}" never guesses it.`,
        ...(own === null ? [] : [`Yours is ${shortIdOf(own)}.`]),
        `Usage: verdikt ${usageOf(entry.card)}`,
      ].join(" "),
      `verdikt help ${entry.name}`,
    );
  }
  if (own === null && given > 0) {
    throw missingWord(entry, given);
  }
}

function endsOwnSession({ path, input }: PlannedCall, actor: Actor): boolean {
  if (actor.kind !== "session") {
    return false;
  }
  const at = (name: string): unknown => Reflect.get(Object(input), name);
  const ends =
    path === "task.archive" ||
    path === "session.archive" ||
    ((path === "task.turn" || path === "session.turn") &&
      at("state") === "off");
  return (
    ends &&
    (at("sessionId") === actor.sessionId || at("taskId") === actor.taskId)
  );
}

export class CommandServer {
  private readonly reader = new CommandLineReader(COMMAND_TREE);
  private readonly help = new CommandHelp(COMMAND_TREE);
  private readonly gate = new CommandGate();
  private readonly limits = new CommandLimits();
  private readonly worker: CommandWorker;
  private readonly asking: CommandAsking;
  private readonly running = new Set<Promise<void>>();
  private readonly timings: CommandServerTimings;

  public constructor(private readonly input: CommandServerInput) {
    const { timings = DEFAULT_COMMAND_TIMINGS } = input;
    this.worker = new CommandWorker(input);
    this.asking = new CommandAsking({
      worker: this.worker,
      questions: input.services.commandQuestions,
      logger: input.logger,
      stopping: input.stopping,
      answerWaitMs: timings.answerWaitMs,
    });
    this.timings = timings;
  }

  public async serve(
    { argv, ...request }: CommandRequest,
    door: CommandDoor,
  ): Promise<void> {
    const work = this.serving({ ...request, argv: commandFirst(argv) }, door);
    this.running.add(work);
    try {
      await work;
    } finally {
      this.running.delete(work);
    }
  }

  public async settled(): Promise<void> {
    await Promise.allSettled(this.running);
  }

  private async serving(
    request: CommandRequest,
    door: CommandDoor,
  ): Promise<void> {
    let exit: CommandExit = COMMAND_EXIT.done;
    try {
      const seat = await this.limits.enter(door.actor, door.signal);
      try {
        exit = await this.answered(request, { door, seat });
      } finally {
        seat.leave();
      }
    } catch (error) {
      const hasLeft = door.signal.aborted && isLeaving(error);
      const failure = failureOf(
        isLeaving(error) && this.input.stopping.aborted
          ? closedRefusal()
          : error,
      );
      if (!failure.expected && !hasLeft) {
        this.input.logger.error("a command failed", {
          command: this.nameOf(request),
          err: error,
        });
      }
      door.send({
        kind: "err",
        text: errorText(failure, voiceOf(request)),
      });
      exit = hasLeft ? COMMAND_EXIT.interrupted : failure.exit;
    }
    this.input.logger[exit === COMMAND_EXIT.done ? "debug" : "info"](
      "a command ran",
      { command: this.nameOf(request), actor: door.actor.kind, exit },
    );
    door.send({ kind: "exit", code: exit });
  }

  private nameOf({ argv }: CommandRequest): string {
    const [noun = "", verb = ""] = argv;
    return (
      (COMMAND_TREE.named(`${noun} ${verb}`) ?? COMMAND_TREE.named(noun))
        ?.name ?? "unknown"
    );
  }

  private async answered(
    request: CommandRequest,
    { door, seat }: { door: CommandDoor; seat: CommandSeat },
  ): Promise<CommandExit> {
    const voice = voiceOf(request);
    const words = this.help.wordsAsked(request.argv);
    if (words !== null) {
      const page = this.help.pageOf(words);
      const { text, found, commands } = page;
      if (!found && voice.json) {
        door.send({ kind: "err", text: errorText(unknownIn(page), voice) });
        return COMMAND_EXIT.mistyped;
      }
      this.print(door, {
        voice,
        output: { text, data: { commands: commands.map(({ card }) => card) } },
      });
      return found ? COMMAND_EXIT.done : COMMAND_EXIT.mistyped;
    }
    const toolWords = door.tool === null ? null : toolWordsOf(request.argv);
    if (toolWords !== null) {
      return answeredByTools(toolWords, { door, seat, voice });
    }
    const line = this.reader.read(request.argv, request.stdin);
    const { entry, shared } = line;
    refuseGuess(line, door.actor);
    if (shared.wait && entry.card.effect === "read") {
      seat.waits();
    }
    const runner = this.input.runnerOf(entry.name);
    if (runner === null) {
      throw new Error(`no runner for ${entry.name}`);
    }
    const timeoutMs =
      shared.timeoutMs ??
      (door.actor.kind === "person" ? null : this.timings.agentTimeoutMs);
    const serving: Serving = {
      line,
      runner,
      request,
      door,
      seat,
      voice,
      rights: await this.worker.facts.rightsOf(door.actor),
      boundary: new SpaceBoundary(door.actor, this.input.spaces),
      minted: [],
      deadline: timeoutMs === null ? null : AbortSignal.timeout(timeoutMs),
    };
    const place = this.worker.placeOf(serving, door.signal);
    const plan = await this.worker.planOf(serving, place);
    if (plan.kind === "show") {
      return this.print(door, { voice, output: plan.output });
    }
    return plan.kind === "watch"
      ? this.watched(serving, plan)
      : this.worked(serving, await this.worker.judge(serving, { plan, place }));
  }

  private print(
    door: CommandDoor,
    { voice, output }: { voice: CommandVoice; output: CommandOutput },
  ): CommandExit {
    const { bytes, data, text, exit = COMMAND_EXIT.done } = output;
    if (bytes !== undefined && !voice.json) {
      door.send({
        kind: "bytes",
        base64: Buffer.from(bytes).toString("base64"),
      });
      return exit;
    }
    door.send({ kind: "out", text: textOf(output, voice) });
    return data === undefined && text === "" ? COMMAND_EXIT.done : exit;
  }

  private async watched(
    { door, voice, seat, deadline }: Serving,
    { pieces }: WatchedPlan,
  ): Promise<CommandExit> {
    seat.waits();
    const ends = AbortSignal.any([
      door.signal,
      this.input.stopping,
      ...(deadline === null ? [] : [deadline]),
    ]);
    const iterator = pieces[Symbol.asyncIterator]();
    const ended = abortOf(ends);
    try {
      for (;;) {
        const next = await Promise.race([iterator.next(), ended]);
        if (next === null && this.input.stopping.aborted) {
          throw closedRefusal();
        }
        if (next === null) {
          return deadline?.aborted === true
            ? COMMAND_EXIT.stillWorking
            : COMMAND_EXIT.interrupted;
        }
        if (next.done === true) {
          return COMMAND_EXIT.done;
        }
        this.print(door, { voice, output: next.value });
      }
    } finally {
      iterator.return?.().catch(() => null);
    }
  }

  private async worked(serving: Serving, judged: Judged): Promise<CommandExit> {
    const { door, line, voice } = serving;
    const { plan, calls } = judged;
    if (line.shared.dryRun) {
      const text = plan.preview ?? previewText(line.entry, plan.calls);
      return this.print(door, {
        voice,
        output: { text, data: previewData(line.entry, plan.calls) },
      });
    }
    const verdict = this.gate.verdictOf(door.actor, calls);
    if (verdict.kind === "person-only") {
      throw new CommandRefusal({
        code: "COMMAND.PERSON_NEEDED",
        message:
          verdict.path === "tool.run"
            ? "Only the user trusts a tool or picks where it comes from. Run it by its name alone: verdikt tool run <tool>"
            : "This is the user's to answer, not yours.",
        exit: COMMAND_EXIT.personNeeded,
      });
    }
    if (verdict.kind === "ask") {
      return this.asking.asked(serving, {
        judged,
        asking: verdict.asking,
      });
    }
    if (verdict.kind === "confirm") {
      await this.confirm(serving, this.finalSaid(judged, serving));
    }
    const { reviewedWith = null } =
      plan.calls.find(({ about }) => about.reviewedWith !== undefined)?.about ??
      {};
    if (reviewedWith !== null) {
      await this.confirm(serving, {
        ask: "Say yes to it?",
        refused: "Read what you say yes to, then add --yes.",
        help: reviewedWith,
      });
    }
    const hidden = await this.hiddenOf(serving, plan);
    this.sayBeforeEnding(serving, plan);
    return this.print(door, {
      voice,
      output: await this.worker.executed(serving, { plan, hidden }),
    });
  }

  private sayBeforeEnding(
    { door, line, voice }: Serving,
    plan: WorkPlan,
  ): void {
    if (plan.calls.some((call) => endsOwnSession(call, door.actor))) {
      door.send({
        kind: "err",
        text: noteText(
          {
            text: `${line.entry.name}: ${titlesOf(plan.calls).join(", ")}. This session ends with it.`,
          },
          voice,
        ),
      });
    }
  }

  private finalSaid({ plan, calls }: Judged, { line }: Serving): Confirmation {
    const asking = calls.flatMap((call, at) => {
      const planned = plan.calls[at];
      return planned === undefined || !cannotBeUndone(call)
        ? []
        : [{ call: planned, effect: call.effect, reasons: [] }];
    });
    const { action, subjects, details } = questionWords(asking);
    const what = `${action} ${subjects.join(", ")}`.trim();
    const lasting = lastingOf(asking);
    return {
      ask: [
        ...details,
        `${what.slice(0, 1).toUpperCase()}${what.slice(1)}? ${lasting ?? "This can't be undone."}`,
      ].join("\n"),
      refused:
        lasting === null
          ? `This cannot be undone: ${what}. Add --yes to do it.`
          : `${lasting} Add --yes to do it.`,
      help: `verdikt help ${line.entry.name}`,
    };
  }

  private async confirm(
    { door, line, request }: Serving,
    { ask, refused, help }: Confirmation,
  ): Promise<void> {
    if (line.shared.yes) {
      return;
    }
    if (!request.tty) {
      throw mistyped(refused, help);
    }
    const answer = await door.ask("confirm", `${ask} [y/N] `);
    if (!YES.has((answer ?? "").trim().toLowerCase())) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_CONFIRMED",
        message: "Nothing was done.",
      });
    }
  }

  private async hiddenOf(
    { door, request, line }: Serving,
    { calls }: WorkPlan,
  ): Promise<string | null> {
    const hidden = calls.find(({ about }) => about.hidden !== undefined)?.about
      .hidden;
    if (hidden === undefined) {
      return null;
    }
    const typed =
      request.stdin ?? (await door.ask("hidden", `${hidden.label}: `));
    const value = typed?.replace(/\r?\n$/u, "") ?? null;
    if (value !== null && value !== "" && value.length < hidden.atLeast) {
      throw mistyped(
        `${hidden.label} holds at least ${String(hidden.atLeast)} characters. Nothing was done.`,
        `verdikt help ${line.entry.name}`,
      );
    }
    if (value === null || value === "") {
      throw mistyped(
        `Type the ${hidden.label.slice(0, 1).toLowerCase()}${hidden.label.slice(1)} when asked, or send it on standard input.`,
        `verdikt help ${line.entry.name}`,
      );
    }
    return value;
  }
}
