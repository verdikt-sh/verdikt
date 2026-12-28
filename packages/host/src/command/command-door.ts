import type { ActorArrival } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import type { CommandFrame } from "@repo/host/command/command-frames";

export interface CommandDoor {
  readonly actor: Actor;
  readonly signal: AbortSignal;
  readonly tool: ActorArrival["tool"];
  send(frame: CommandFrame): void;
  ask(kind: "confirm" | "hidden", text: string): Promise<string | null>;
}
