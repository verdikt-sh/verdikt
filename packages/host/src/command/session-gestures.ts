import type { SessionGestures } from "@repo/core/modules/session/session.service";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export function gesturesOf({ gestures, actor }: RunnerPlace): SessionGestures {
  if (gestures === null) {
    throw new CommandRefusal({
      code: "COMMAND.OUTSIDE_SESSION",
      message:
        actor.kind === "step"
          ? "Only the agent of a session does this, not a script of a flow."
          : "This command only works inside a session of Verdikt.",
    });
  }
  return gestures;
}

export function refusedGesture(refusal: string): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.GESTURE_REFUSED",
    message: refusal,
  });
}
