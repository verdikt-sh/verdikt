import type {
  CommandPlan,
  CommandRunner,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export class FlowAnswerRunner implements CommandRunner<"flow answer"> {
  public plan(): Promise<CommandPlan> {
    return Promise.reject(
      new CommandRefusal({
        code: "COMMAND.NOTIFY_ONLY",
        message:
          "Only the notify script of a step gives back an answer this way.",
        help: "verdikt step answer <step> <answer>",
      }),
    );
  }
}
