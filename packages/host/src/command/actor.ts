import {
  type CommandActor,
  commandActorKeyOf,
} from "@repo/core/modules/session/session.service";

export interface PersonActor {
  readonly kind: "person";
  readonly via: "window" | "terminal";
}

export type Actor = PersonActor | CommandActor;

export type CallingActor = Actor & { readonly writesWith: string | null };

export const AT_THE_WINDOW: CallingActor = {
  kind: "person",
  via: "window",
  writesWith: null,
};

export const AT_THE_TERMINAL: PersonActor = { kind: "person", via: "terminal" };

export function isAtTheWindow(actor: Actor): boolean {
  return actor.kind === "person" && actor.via === "window";
}

export function actorKeyOf(actor: Actor): string {
  return actor.kind === "person" ? "person" : commandActorKeyOf(actor);
}
