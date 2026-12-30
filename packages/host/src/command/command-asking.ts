import type {
  CommandQuestionService,
  CommandQuestionSettlement,
} from "@repo/core/modules/command-question/command-question.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import { failureOf } from "@repo/host/command/command-failure";
import { cannotBeUndone, leavesOwnTask } from "@repo/host/command/command-gate";
import {
  doneText,
  lastingOf,
  questionWords,
} from "@repo/host/command/command-output";
import type { WorkPlan } from "@repo/host/command/command-plan";
import {
  closedRefusal,
  CommandRefusal,
} from "@repo/host/command/command-refusal";
import {
  abortOf,
  type Judged,
  ownerOf,
  sameRequest,
  sameWork,
  type Serving,
  textOf,
} from "@repo/host/command/command-serving";
import {
  type CommandVoice,
  errorData,
  errorText,
  jsonText,
  noteText,
} from "@repo/host/command/command-voice";
import type {
  CommandWorker,
  DoneWork,
} from "@repo/host/command/command-worker";
import { shortIdOf } from "@repo/host/command/object-names";

export interface CommandAskingInput {
  readonly worker: CommandWorker;
  readonly questions: CommandQuestionService;
  readonly logger: Pick<LoggerPort, "error">;
  readonly stopping: AbortSignal;
  readonly answerWaitMs: number;
}

const FAILED = {
  code: "COMMAND.FAILED",
  message: "The user said yes, but it failed.",
  help: null,
};
const NO_ANSWER_YET = "The user has not answered yet. The question stays open.";
const SAID_NO = "The user said no. Do not try again another way.";
const OUTSIDE_TASK = "A script of a flow acts outside its own task";
const LIST_QUESTIONS = "verdikt question list";

const LEFT = "The caller left.";

class FollowedWork {
  public followers = 0;
  public readonly left = new AbortController();
  private finished: DoneWork | null = null;

  public get done(): DoneWork | null {
    return this.finished;
  }

  public finish(done: DoneWork): void {
    this.finished = done;
  }
}

function saidPlainly(voice: CommandVoice): CommandVoice {
  return { ...voice, json: false };
}

async function leaving(signal: AbortSignal): Promise<never> {
  await abortOf(signal);
  throw new DOMException(LEFT, "AbortError");
}

export class CommandAsking {
  private readonly works = new WeakMap<
    Promise<CommandQuestionSettlement>,
    FollowedWork
  >();

  public constructor(private readonly input: CommandAskingInput) {}

  public async asked(
    serving: Serving,
    { judged, asking }: { judged: Judged; asking: readonly number[] },
  ): Promise<CommandExit> {
    const { door, rights, line } = serving;
    const places = await this.input.worker.facts.placesOf(judged.plan.calls, {
      rights,
      host: judged.place.host,
    });
    const asked = asking.flatMap((at) => {
      const call = judged.plan.calls[at];
      const judgedCall = judged.calls[at];
      return call === undefined || judgedCall === undefined
        ? []
        : [
            {
              call,
              effect: judgedCall.effect,
              reasons: [
                ...(places[at] ?? []),
                ...(leavesOwnTask(door.actor.kind, judgedCall)
                  ? [OUTSIDE_TASK]
                  : []),
                ...judgedCall.facts.reasons,
              ],
              judgedCall,
            },
          ];
    });
    const [first] = asked;
    const typed =
      judged.plan.calls.find(({ about }) => about.hidden !== undefined)?.about
        .hidden ?? null;
    const work = new FollowedWork();
    serving.seat.waits();
    const words = questionWords(asked);
    const question = await this.input.questions.ask({
      owner: ownerOf(door.actor),
      asker: rights.label,
      ...words,
      cannotUndo: asked.some(({ judgedCall }) => cannotBeUndone(judgedCall)),
      lasting: lastingOf(asked),
      review: first?.effect.review ?? null,
      calls: asked.map(({ call }) => ({
        procedure: call.path,
        input: call.about.reviewed ?? call.input,
      })),
      hidden: typed && { label: typed.label, atLeast: typed.atLeast },
      key: sameRequest(serving, judged),
      run: (hidden) => this.allowed(serving, { before: judged, hidden, work }),
    });
    if (question === null) {
      throw new CommandRefusal({
        code: "COMMAND.TOO_MANY_QUESTIONS",
        message: "Too many questions already wait for the user.",
        help: LIST_QUESTIONS,
        exit: COMMAND_EXIT.personNeeded,
      });
    }
    if (!question.isKnown) {
      this.works.set(question.settlement, work);
    }
    this.sayAsked(serving, { ...question, ...words });
    const settlement = await this.input.questions.waitFor(
      question.settlement,
      AbortSignal.any([
        door.signal,
        this.input.stopping,
        AbortSignal.timeout(
          Math.min(
            line.shared.timeoutMs ?? this.input.answerWaitMs,
            this.input.answerWaitMs,
          ),
        ),
      ]),
    );
    const followed = this.works.get(question.settlement) ?? work;
    if (
      line.shared.wait &&
      settlement?.outcome === "done" &&
      followed.done !== null
    ) {
      return this.follow(serving, { done: followed.done, work: followed });
    }
    return this.told(serving, {
      plan: judged.plan,
      settlement,
      id: question.id,
    });
  }

  private async follow(
    serving: Serving,
    { done, work }: { done: DoneWork; work: FollowedWork },
  ): Promise<CommandExit> {
    const { door, voice } = serving;
    work.followers += 1;
    try {
      const output = await Promise.race([
        this.input.worker.told(serving, { done, waits: true }),
        leaving(door.signal),
      ]);
      door.send({ kind: "out", text: textOf(output, voice) });
      return output.exit ?? COMMAND_EXIT.done;
    } finally {
      work.followers -= 1;
      if (work.followers === 0) {
        work.left.abort();
      }
    }
  }

  private sayAsked(
    { door, voice }: Serving,
    {
      id,
      isKnown,
      action,
      subjects,
    }: {
      id: string;
      isKnown: boolean;
      action: string;
      subjects: readonly string[];
    },
  ): void {
    const short = shortIdOf(id);
    const what = `${action} ${subjects.join(", ")}`.trim();
    door.send({
      kind: "err",
      text: noteText(
        {
          text: `${isKnown ? "The user was already asked" : "Asked the user"} (question ${short}): ${what}. Waiting for the answer. It stays open if you leave: verdikt question show ${short} --wait`,
          data: { questionId: id },
        },
        voice,
      ),
    });
  }

  private told(
    { door, line, voice }: Serving,
    {
      plan,
      settlement,
      id,
    }: {
      plan: WorkPlan;
      settlement: CommandQuestionSettlement | null;
      id: string;
    },
  ): CommandExit {
    if (settlement === null && this.input.stopping.aborted) {
      throw new CommandRefusal({
        code: closedRefusal().code,
        message: "Verdikt closed. Nothing was done.",
        exit: COMMAND_EXIT.notOpen,
      });
    }
    if (settlement === null) {
      throw new CommandRefusal({
        code: "COMMAND.PERSON_NEEDED",
        message: NO_ANSWER_YET,
        help: `verdikt question show ${shortIdOf(id)} --wait`,
        exit: COMMAND_EXIT.personNeeded,
        data: { questionId: id },
      });
    }
    if (settlement.outcome === "done") {
      door.send({
        kind: "out",
        text: voice.json
          ? jsonText(
              settlement.data ?? {
                message: doneText(line.entry, plan.calls),
              },
            )
          : (settlement.message ?? doneText(line.entry, plan.calls)),
      });
      return COMMAND_EXIT.done;
    }
    if (settlement.outcome === "failed") {
      door.send({
        kind: "err",
        text: voice.json
          ? jsonText(settlement.data ?? { error: FAILED })
          : (settlement.message ?? FAILED.message),
      });
      return COMMAND_EXIT.refused;
    }
    throw new CommandRefusal(
      settlement.outcome === "denied"
        ? { code: "COMMAND.DENIED", message: SAID_NO }
        : {
            code: "COMMAND.WITHDRAWN",
            message: "The question was withdrawn. Nothing was done.",
          },
    );
  }

  private async allowed(
    serving: Serving,
    {
      before,
      hidden,
      work,
    }: { before: Judged; hidden: string | null; work: FollowedWork },
  ): Promise<CommandQuestionSettlement> {
    const voice = saidPlainly(serving.voice);
    try {
      const rights = await this.input.worker.facts.rightsOf(serving.door.actor);
      const again: Serving = {
        ...serving,
        rights,
        boundary: serving.boundary.again(),
        deadline: null,
      };
      const place = this.input.worker.placeOf(
        again,
        AbortSignal.any([this.input.stopping, work.left.signal]),
      );
      const plan = await this.input.worker.planOf(again, place);
      const now =
        plan.kind === "do"
          ? await this.input.worker.judge(again, { plan, place })
          : null;
      if (now === null || sameWork(now) !== sameWork(before)) {
        throw new CommandRefusal({
          code: "COMMAND.CHANGED",
          message:
            "What the user was asked about changed since. Nothing was done.",
          help: "Run the command again.",
        });
      }
      const done = await this.input.worker.done(again, {
        plan: now.plan,
        hidden,
      });
      const output = await this.input.worker.told(again, {
        done,
        waits: false,
      });
      work.finish(done);
      return {
        outcome: "done",
        message: textOf(output, voice),
        data: output.data ?? null,
      };
    } catch (error) {
      const failure = failureOf(error);
      if (!failure.expected) {
        this.input.logger.error("a command the user allowed failed", {
          command: serving.line.entry.name,
          err: error,
        });
      }
      return {
        outcome: "failed",
        message: errorText(failure, voice),
        data: errorData(failure, voice),
      };
    }
  }
}
