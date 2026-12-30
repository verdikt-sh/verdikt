import type { CommandActor } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import type { CommandDoor } from "@repo/host/command/command-door";
import type { ActorRights } from "@repo/host/command/command-facts";
import type { CommandRequest } from "@repo/host/command/command-frames";
import { type JudgedCall, rulesHeld } from "@repo/host/command/command-gate";
import type { CommandSeat } from "@repo/host/command/command-limits";
import type {
  AnyRunner,
  CommandOutput,
  RunnerPlace,
  WorkPlan,
} from "@repo/host/command/command-plan";
import { printable } from "@repo/host/command/command-text";
import {
  type CommandVoice,
  drawnText,
  jsonText,
} from "@repo/host/command/command-voice";
import type { CommandLine } from "@repo/host/command/command-words";
import type { SpaceBoundary } from "@repo/host/command/space-boundary";

export interface Serving {
  readonly line: CommandLine;
  readonly runner: AnyRunner;
  readonly request: CommandRequest;
  readonly door: CommandDoor;
  readonly rights: ActorRights;
  readonly minted: string[];
  readonly deadline: AbortSignal | null;
  readonly voice: CommandVoice;
  readonly seat: CommandSeat;
  readonly boundary: SpaceBoundary;
}

export interface Judged {
  readonly plan: WorkPlan;
  readonly place: RunnerPlace;
  readonly calls: readonly JudgedCall[];
}

export function ownerOf(actor: Actor): CommandActor {
  if (actor.kind === "person") {
    throw new Error("a person is asked by no question");
  }
  return actor;
}

function askedWork({ plan, calls }: Judged): readonly unknown[] {
  return [
    plan.calls.map(({ path, input, about }) => [
      path,
      about.judged ?? input,
      about.detail ?? null,
      about.asOf ?? null,
    ]),
    calls.map((call) => [rulesHeld(call), call.facts.reasons]),
  ];
}

export function sameWork(judged: Judged): string {
  return JSON.stringify(askedWork(judged));
}

export function sameRequest(
  { line: { entry }, minted }: Serving,
  judged: Judged,
): string {
  const asked = JSON.stringify([entry.name, askedWork(judged)]);
  return minted.reduce((key, id) => key.replaceAll(id, "minted"), asked);
}

export function textOf(
  { data, text, verbatim }: CommandOutput,
  voice: CommandVoice,
): string {
  if (voice.json) {
    return jsonText(data);
  }
  return verbatim === true ? printable(text) : drawnText(text, voice);
}

export function abortOf(signal: AbortSignal): Promise<null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    signal.addEventListener(
      "abort",
      () => {
        resolve(null);
      },
      { once: true },
    );
  });
}
