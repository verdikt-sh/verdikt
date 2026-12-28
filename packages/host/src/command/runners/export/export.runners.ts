import { told } from "@repo/host/command/call-outcome";
import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";

export const exportRunners: RunnersOf<"export"> = {
  "export create": fromCard("export create", {
    after: told({
      path: "export.run",
      text: ({ name, shownPath }) =>
        `Exported to ${shownPath}. Show it: verdikt export reveal ${name}`,
    }),
  }),
  "export reveal": fromCard("export reveal"),
};
