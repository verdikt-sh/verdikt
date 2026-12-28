import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { hasFolder } from "../../kit/paths.js";

const spawning = /^((node:)?child_process|node-pty)(\/|$)/;
const allowedFolders = [
  "packages/core/src/modules/process/adapters/process",
  "packages/core/src/modules/pty/adapters/pty",
  "packages/core/src/modules/shell-environment/adapters/shell-environment",
  "packages/core/src/modules/process/adapters/watchdog",
];

export const onlyProcessAdaptersSpawn = {
  id: "only-process-adapters-spawn",
  meta: {
    type: "problem",
    docs: {
      description:
        "Allow `child_process` and `node-pty` only in the adapters that start a process (process, watchdog, pty and the login shell read) and in the entry of the `verdikt` command, which hands its terminal to one child and ends with it, because every process needs an owner that kills it.",
    },
    schema: [],
    messages: {
      spawning:
        "`{{source}}` starts a process nobody will kill on the next crash. Every process has an owner: go through `ProcessService` of `packages/core/src/modules/process`, which records it, hands it to the watchdog and kills its whole tree on every exit path. Specs may spawn freely, and the desktop supervisor has its own rule.",
    },
  },
  create(context) {
    const { filename } = context;
    if (
      filename.endsWith(".spec.ts") ||
      filename.endsWith("apps/desktop/src/main/utility-child-supervisor.ts") ||
      filename.endsWith("packages/cli/src/main.ts") ||
      allowedFolders.some((folder) => hasFolder(filename, folder))
    )
      return {};
    return moduleSourceVisitors((node, source) => {
      if (spawning.test(source))
        context.report({ node, messageId: "spawning", data: { source } });
    });
  },
};
