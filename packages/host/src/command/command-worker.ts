import type { AppRequests } from "@repo/host/command/app-calls";
import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import { CommandFacts } from "@repo/host/command/command-facts";
import type { JudgedCall } from "@repo/host/command/command-gate";
import { doneText, outputOf } from "@repo/host/command/command-output";
import { CommandPlace } from "@repo/host/command/command-place";
import type {
  CallAnswer,
  CommandOutput,
  CommandPlan,
  PlannedCall,
  RunnerPlace,
  WorkPlan,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import {
  abortOf,
  type Judged,
  type Serving,
} from "@repo/host/command/command-serving";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { noteText } from "@repo/host/command/command-voice";
import { HostProcedures } from "@repo/host/command/host-procedures";
import { isStart, sessionsMadeIn } from "@repo/host/command/session-starting";
import { StartedSessions } from "@repo/host/command/started-sessions";
import type { HostRouter, HostServices } from "@repo/host/rpc/host.router";

export interface CommandWorkerInput {
  readonly router: HostRouter;
  readonly services: HostServices;
  readonly app: AppRequests;
  readonly stopping: AbortSignal;
}

function withHidden(call: PlannedCall, value: string | null): PlannedCall {
  const { hidden } = call.about;
  return hidden === undefined || value === null
    ? call
    : {
        ...call,
        input: { ...Object(call.input), [hidden.field]: value },
      };
}

export interface AllowedWork {
  readonly plan: WorkPlan;
  readonly hidden: string | null;
}

export interface DoneWork {
  readonly plan: WorkPlan;
  readonly answers: readonly CallAnswer[];
}

export class CommandWorker {
  public readonly facts: CommandFacts;
  private readonly procedures: HostProcedures;
  private readonly started: StartedSessions;

  public constructor(private readonly input: CommandWorkerInput) {
    const { router, services, app } = input;
    this.procedures = new HostProcedures(router, services, COMMAND_TREE, app);
    this.facts = new CommandFacts(services);
    this.started = new StartedSessions(services.sessions);
  }

  public placeOf(
    { door, rights, request, minted, voice, boundary }: Serving,
    signal: AbortSignal,
  ): RunnerPlace {
    return new CommandPlace({
      boundary,
      actor: door.actor,
      rights,
      request,
      signal,
      minted,
      say: (text, data) => {
        door.send({ kind: "err", text: noteText({ text, data }, voice) });
      },
      procedures: this.procedures,
      sessions: this.input.services.sessions,
      questions: this.input.services.commandQuestions,
    });
  }

  public planOf(
    { line, runner }: Serving,
    at: RunnerPlace,
  ): Promise<CommandPlan> {
    const { words, options, shared } = line;
    return runner.plan({ words, options, shared, line, at });
  }

  public async judge(
    { rights, line }: Serving,
    { plan, place }: { plan: WorkPlan; place: RunnerPlace },
  ): Promise<Judged> {
    for (const call of plan.calls) {
      await this.procedures.refuseIfWrong(
        call,
        `verdikt help ${line.entry.name}`,
      );
    }
    const starts = sessionsMadeIn(plan.calls);
    const calls = await Promise.all(
      plan.calls.map(async (call): Promise<JudgedCall> => {
        const effect = this.procedures.effectOf(call);
        const facts = await this.facts.of(call, {
          effect,
          rights,
          host: place.host,
          starts,
        });
        return { path: call.path, effect, facts };
      }),
    );
    return { plan, place, calls };
  }

  public async executed(
    serving: Serving,
    work: AllowedWork,
  ): Promise<CommandOutput> {
    const waits = serving.line.shared.wait;
    if (waits) {
      serving.seat.waits();
    }
    return this.told(serving, {
      done: await this.done(serving, work),
      waits,
    });
  }

  public async done(
    { line: { entry }, door, voice, boundary }: Serving,
    { plan, hidden }: AllowedWork,
  ): Promise<DoneWork> {
    const calls = plan.calls.map((call) => withHidden(call, hidden));
    const answers: CallAnswer[] = [];
    const tried = new Set<string>();
    const giveBack = await this.started.reserve(door.actor, calls);
    try {
      for (const call of calls) {
        tried.add(call.path.split(".")[0] ?? call.path);
        answers.push(
          await this.procedures.run(call, {
            actor: door.actor,
            signal: this.input.stopping,
            boundary,
          }),
        );
      }
    } catch (error) {
      giveBack();
      const told = plan.calls
        .slice(0, answers.length)
        .filter((one) => !isStart(one));
      if (told.length > 0) {
        const text = doneText(entry, told);
        door.send({
          kind: "err",
          text: noteText({ text: `${text}\nThen it stopped:` }, voice),
        });
      }
      throw (await plan.failed?.(error)) ?? error;
    } finally {
      this.input.services.commandWrites.wrote(tried);
    }
    return { plan, answers };
  }

  public async told(
    { line: { entry }, deadline }: Serving,
    { done: { plan, answers }, waits }: { done: DoneWork; waits: boolean },
  ): Promise<CommandOutput> {
    if (plan.after === undefined) {
      return outputOf(entry, { calls: plan.calls, answers });
    }
    const after = plan.after(answers, { waits });
    const output =
      deadline === null || !waits
        ? await after
        : await Promise.race([after, this.outOfTime(deadline, plan)]);
    return output ?? outputOf(entry, { calls: plan.calls, answers });
  }

  private async outOfTime(
    deadline: AbortSignal,
    { lookAgain, started }: WorkPlan,
  ): Promise<never> {
    await abortOf(deadline);
    const data = started?.();
    throw new CommandRefusal({
      code: "COMMAND.STILL_WORKING",
      message: "It still works. Nothing was stopped.",
      help:
        (typeof lookAgain === "function" ? lookAgain() : lookAgain) ??
        "verdikt task list",
      ...(data === undefined ? {} : { data }),
      exit: COMMAND_EXIT.stillWorking,
    });
  }
}
