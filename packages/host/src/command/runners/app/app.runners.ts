import {
  type CommandRunner,
  planned,
  type RunnersOf,
} from "@repo/host/command/command-plan";
import { AppOpenRunner } from "@repo/host/command/runners/app/app-open.runner";
import { AppShowRunner } from "@repo/host/command/runners/app/app-show.runner";

const quit: CommandRunner<"app quit"> = {
  plan: () =>
    Promise.resolve({
      kind: "do",
      calls: [
        planned("electronBridge.verdikt:quit-answer", {
          input: { kind: "quit" },
          about: { title: null },
        }),
      ],
    }),
};

const move: CommandRunner<"app move"> = {
  plan: () =>
    Promise.resolve({
      kind: "do",
      calls: [
        planned("electronBridge.verdikt:app-move-request", {
          input: { kind: "move" },
          about: { title: null },
        }),
      ],
    }),
};

export const appRunners: RunnersOf<"app"> = {
  "app move": move,
  "app quit": quit,
  "app show": new AppShowRunner(),
  "app open": new AppOpenRunner(),
};
