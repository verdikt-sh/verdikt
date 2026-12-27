import type { Actor } from "@repo/host/command/actor";
import type { CommandFrame } from "@repo/host/command/command-frames";

export interface CommandDoor {
  readonly actor: Actor;
  readonly signal: AbortSignal;
  send(frame: CommandFrame): void;
  ask(kind: "confirm" | "hidden", text: string): Promise<string | null>;
}
