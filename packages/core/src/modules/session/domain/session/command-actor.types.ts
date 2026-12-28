export interface SessionCommandActor {
  readonly kind: "session";
  readonly taskId: string;
  readonly sessionId: string;
}

export interface StepCommandActor {
  readonly kind: "step";
  readonly taskId: string;
  readonly runId: string;
  readonly seq: number;
}

export type CommandActor = SessionCommandActor | StepCommandActor;

export function commandActorKeyOf(actor: CommandActor): string {
  return actor.kind === "session"
    ? `session:${actor.sessionId}`
    : `step:${actor.runId}/${String(actor.seq)}`;
}
