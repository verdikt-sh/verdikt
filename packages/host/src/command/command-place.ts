import type { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import {
  type AwaitedAnswer,
  SESSION_PERMISSION_MODES,
  type SessionGestures,
  type SessionPermissionMode,
  type SessionService,
} from "@repo/core/modules/session/session.service";
import { type Actor, actorKeyOf } from "@repo/host/command/actor";
import type { ActorRights } from "@repo/host/command/command-facts";
import type { CommandRequest } from "@repo/host/command/command-frames";
import type {
  AskedQuestion,
  ObjectNames,
  OwnPlace,
  ProcedurePath,
  ReadingHost,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { HostObjectNames } from "@repo/host/command/host-object-names";
import type { HostProcedures } from "@repo/host/command/host-procedures";
import { objectNamed } from "@repo/host/command/object-names";
import { questionShown } from "@repo/host/command/question-shown";
import type { SpaceBoundary } from "@repo/host/command/space-boundary";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

export interface CommandPlaceInput {
  readonly actor: Actor;
  readonly rights: ActorRights;
  readonly request: CommandRequest;
  readonly signal: AbortSignal;
  readonly minted: string[];
  readonly say: (text: string, data?: unknown) => void;
  readonly procedures: HostProcedures;
  readonly boundary: SpaceBoundary;
  readonly sessions: Pick<SessionService, "modes" | "gesturesOf" | "rightsOf">;
  readonly questions: CommandQuestionService;
}

export function ownPlaceOf(actor: Actor): OwnPlace {
  return {
    taskId: actor.kind === "person" ? null : actor.taskId,
    sessionId: actor.kind === "session" ? actor.sessionId : null,
  };
}

function isMode(mode: string): mode is SessionPermissionMode {
  return SESSION_PERMISSION_MODES.some((known) => known === mode);
}

export class CommandPlace implements RunnerPlace {
  public readonly actor: Actor;
  public readonly own: OwnPlace;
  public readonly cwd: string;
  public readonly stdin: string | null;
  public readonly signal: AbortSignal;
  public readonly host: ReadingHost;
  public readonly names: ObjectNames;
  public readonly gestures: SessionGestures | null;
  private mintedSoFar = 0;

  public constructor(private readonly input: CommandPlaceInput) {
    const { actor, request, signal, procedures, boundary } = input;
    this.actor = actor;
    this.own = ownPlaceOf(actor);
    this.cwd = request.cwd;
    this.stdin = request.stdin;
    this.signal = signal;
    this.gestures =
      actor.kind === "session"
        ? input.sessions.gesturesOf(actor.sessionId)
        : null;
    this.host = procedures.reading(boundary);
    this.names = new HostObjectNames(this.host, {
      ...this.own,
      cwd: this.cwd,
    });
  }

  public mint(): string {
    const { minted } = this.input;
    const known = minted[this.mintedSoFar];
    this.mintedSoFar += 1;
    if (known !== undefined) {
      return known;
    }
    const id = createUuidV7();
    minted.push(id);
    return id;
  }

  public shapeOf(path: ProcedurePath): ReadonlyMap<string, unknown> {
    return this.input.procedures.inputShapeOf(path);
  }

  public say(text: string, data?: unknown): void {
    this.input.say(text, data);
  }

  public async awaitedIn(sessionId: string): Promise<AwaitedAnswer[]> {
    return (await this.input.sessions.rightsOf(sessionId))?.awaited ?? [];
  }

  public async question(
    word: string,
    waitMs: number | null,
  ): Promise<AskedQuestion> {
    const { questions, signal } = this.input;
    const known = questions.everyId().flatMap((id) => {
      const found = questions.find(id);
      return found !== null &&
        (this.actor.kind === "person" ||
          actorKeyOf(found.question.owner) === actorKeyOf(this.actor))
        ? [found]
        : [];
    });
    const { id, title, found } = objectNamed(word, {
      kind: "question",
      list: "verdikt question list",
      objects: known.map((one) => ({
        id: one.question.id,
        title: `${one.question.action} ${one.question.subjects.join(", ")}`,
        found: one,
      })),
    });
    const waits = [
      signal,
      ...(waitMs === null ? [] : [AbortSignal.timeout(waitMs)]),
    ];
    const settlement = found.isSettled
      ? await found.settlement
      : await questions.waitFor(
          found.settlement,
          waitMs === 0 ? AbortSignal.abort() : AbortSignal.any(waits),
        );
    return {
      id,
      text: `${found.question.asker} wants to ${title}`,
      details: found.question.details,
      cannotUndo: found.question.cannotUndo,
      lasting: found.question.lasting,
      hidden: found.question.hidden,
      shown: questionShown(found.question),
      settlement,
    };
  }

  public startingMode(
    asked: string | null,
    preferred: SessionPermissionMode,
  ): Promise<SessionPermissionMode> {
    if (asked !== null && !isMode(asked)) {
      return Promise.reject(
        new CommandRefusal({
          code: "COMMAND.MISTYPED",
          message: `--permission takes one of ${SESSION_PERMISSION_MODES.join(", ")}.`,
          exit: 2,
        }),
      );
    }
    if (this.actor.kind !== "session") {
      return Promise.resolve(asked ?? preferred);
    }
    const { mode, allowed } = this.input.sessions.modes().startingMode({
      asked,
      preferred,
      parent: this.input.rights.permissionMode,
    });
    return mode === null
      ? Promise.reject(
          new CommandRefusal({
            code: "COMMAND.WIDER_RIGHTS",
            message: `A session you start never has more rights than yours. Use --permission ${allowed.join(" or ")}.`,
          }),
        )
      : Promise.resolve(mode);
  }
}
