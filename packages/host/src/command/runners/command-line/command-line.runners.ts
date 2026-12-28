import {
  absentText,
  installedText,
  installPlan,
  removedText,
  statusText,
} from "@repo/host/command/command-line-text";
import { type RunnersOf, show } from "@repo/host/command/command-plan";

export const commandLineRunners: RunnersOf<"command-line"> = {
  "command-line status": {
    plan: () => Promise.resolve(installPlan("commandInstall.get", statusText)),
  },
  "command-line install": {
    plan: () =>
      Promise.resolve(installPlan("commandInstall.install", installedText)),
  },
  "command-line remove": {
    plan: async ({ at }) => {
      const install = await at.host.commandInstall.get();
      return install.state === "absent"
        ? show(install, absentText(install))
        : installPlan("commandInstall.remove", removedText);
    },
  },
};
