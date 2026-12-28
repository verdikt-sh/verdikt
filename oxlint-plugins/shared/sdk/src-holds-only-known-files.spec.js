import { suite } from "../../kit/cases.js";
import { inSdk } from "./sdk-sandbox.js";
import { srcHoldsOnlyKnownFiles as rule } from "./src-holds-only-known-files.js";

const source = "export const hostPortRequest = 1;";
const says = {
  subfolder: /sits in a subfolder of `packages\/sdk\/src`/,
  unknown: /is not a file `packages\/sdk\/src` accepts/,
};

suite(rule, {
  accepts: [
    ...[
      "index.ts",
      "electron-bridge.ts",
      "electron-client.ts",
      "exception-codes.ts",
      "terminal-channel.ts",
      "terminal-channel.spec.ts",
      "uuid-v7.ts",
      "uuid-v7.spec.ts",
      "task-title.ts",
      "task-title.spec.ts",
      "start-choice.ts",
      "start-choice.spec.ts",
      "default-agent.ts",
      "default-agent.spec.ts",
      "step-model.ts",
      "step-model.spec.ts",
      "automation-title.ts",
      "automation-title.spec.ts",
      "storage-alert-words.ts",
      "storage-alert-words.spec.ts",
      "shortcuts.ts",
      "keymap.ts",
      "keymap.spec.ts",
      "shortcut-changes.ts",
      "shortcut-changes.spec.ts",
      "flow-run-step.ts",
      "flow-local.ts",
      "flow-step.ts",
      "variant-path.ts",
      "variant-path.spec.ts",
      "label.ts",
      "label.spec.ts",
      "themes.gen.ts",
      "command-card.ts",
      "commands.ts",
      "commands.spec.ts",
      "author-line.ts",
      "doc-url.ts",
      "system.commands.ts",
      "feature-flags.commands.ts",
      "system.contract.ts",
      "feature-flags.contract.ts",
      "electron-client.spec.ts",
      "index.spec.ts",
      "system.contract.spec.ts",
    ].map((fileName) => ({
      title: `the sdk file ${fileName}`,
      file: inSdk(fileName),
      source,
    })),
    {
      title: "a file of another package",
      file: "/work/verdikt/packages/host/src/rpc/host.router.ts",
      source,
    },
    {
      title: "a file of the sdk outside src",
      file: "/work/verdikt/packages/sdk/vitest.config.ts",
      source,
    },
  ],
  rejects: [
    {
      title: "a file in a subfolder",
      file: inSdk("contracts/system.contract.ts"),
      source,
      problems: [{ says: says.subfolder, line: 1, column: 1 }],
    },
    ...[
      "helpers.ts",
      "system.schema.ts",
      "System.contract.ts",
      "system.contract.tsx",
      "helpers.spec.ts",
      "electron-client.test.ts",
      ".contract.ts",
      ".commands.ts",
      "System.commands.ts",
    ].map((fileName) => ({
      title: `the unknown file ${fileName}`,
      file: inSdk(fileName),
      source,
      problems: [{ says: says.unknown }],
    })),
  ],
});
