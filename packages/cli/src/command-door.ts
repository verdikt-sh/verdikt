import type {
  CommandFrame,
  CommandRequest,
} from "@repo/host/command/command-frames";

export interface DoorCall {
  readonly request: CommandRequest;
  readonly signal: AbortSignal;
  readonly heard: (frame: CommandFrame) => Promise<string | null>;
}

export type DoorOutcome =
  | { readonly kind: "ended" }
  | { readonly kind: "cut" }
  | { readonly kind: "refused"; readonly text: string }
  | { readonly kind: "closed" };

export interface ClientDoor {
  readonly call: (call: DoorCall) => Promise<DoorOutcome>;
}
