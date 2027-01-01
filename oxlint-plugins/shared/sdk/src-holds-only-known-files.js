import { reportOnWholeFile } from "../../kit/plugin.js";
import { locateInSdkSource, readContractName } from "./sdk-file.js";

const fixedFiles = new Set([
  "index.ts",
  "electron-bridge.ts",
  "electron-client.ts",
  "exception-code-list.ts",
  "exception-codes.ts",
  "command-card.ts",
  "commands.ts",
  "author-line.ts",
  "doc-url.ts",
  "terminal-channel.ts",
  "uuid-v7.ts",
  "task-title.ts",
  "start-choice.ts",
  "default-agent.ts",
  "step-model.ts",
  "automation-title.ts",
  "insights-policies.ts",
  "storage-alert-words.ts",
  "rule-pattern.ts",
  "send-rule.ts",
  "shortcuts.ts",
  "keymap.ts",
  "shortcut-changes.ts",
  "flow-run-step.ts",
  "flow-local.ts",
  "flow-step.ts",
  "variant-path.ts",
  "label.ts",
  "themes.gen.ts",
]);
const specEnding = ".spec.ts";
const commandsFileName = /^[a-z0-9]+(?:-[a-z0-9]+)*\.commands\.ts$/;

export const srcHoldsOnlyKnownFiles = {
  id: "src-holds-only-known-files",
  meta: {
    type: "problem",
    docs: {
      description:
        "Restrict packages/sdk/src to contracts, the cards of their commands, the card type and the table of cards, the address of a document, index.ts, the Electron bridge and client, the list of the exception codes, how they are read, the terminal channel, the UUIDv7 minter, the task title rule, the rule of a start choice, the rule of the default agent, the model a step runs with, the title of an automation's run, the words of a storage alert, the rule of what is sent, the keyboard shortcuts, the keymap the user makes of them and the changes that make it, the steps and suspension of a flow run, the steps of a flow and how they changed, the paths inside a variant's folder, the grammar of a label, the generated list of themes, and their specs, with no subfolder.",
    },
    schema: [],
  },
  create(context) {
    return reportOnWholeFile(
      context,
      describeUnknownFile(locateInSdkSource(context.filename)),
    );
  },
};

function describeUnknownFile(place) {
  if (place === null) return null;
  if (place.folders.length > 0) {
    return `\`${[...place.folders, place.fileName].join("/")}\` sits in a subfolder of \`packages/sdk/src\`, which stays flat so the whole host contract reads at a glance. Move it to \`src/\` as a \`<module>.contract.ts\`, or out of the sdk if it is not part of the contract or the Electron client.`;
  }
  if (isKnownFile(place.fileName)) return null;
  return `\`${place.fileName}\` is not a file \`packages/sdk/src\` accepts: only \`<module>.contract.ts\`, \`<module>.commands.ts\`, \`command-card.ts\`, \`commands.ts\`, \`author-line.ts\`, \`doc-url.ts\`, \`index.ts\`, \`electron-bridge.ts\`, \`electron-client.ts\`, \`exception-code-list.ts\`, \`exception-codes.ts\`, \`terminal-channel.ts\`, \`uuid-v7.ts\`, \`task-title.ts\`, \`start-choice.ts\`, \`default-agent.ts\`, \`step-model.ts\`, \`automation-title.ts\`, \`insights-policies.ts\`, \`storage-alert-words.ts\`, \`rule-pattern.ts\`, \`send-rule.ts\`, \`shortcuts.ts\`, \`keymap.ts\`, \`shortcut-changes.ts\`, \`flow-run-step.ts\`, \`flow-local.ts\`, \`flow-step.ts\`, \`variant-path.ts\`, \`label.ts\`, \`themes.gen.ts\` and a \`*.spec.ts\` beside one of them, because everything here ships to the UI bundle. Fold it into one of those files or move it out of the sdk.`;
}

function isKnownFile(fileName) {
  const tested = fileName.endsWith(specEnding)
    ? `${fileName.slice(0, -specEnding.length)}.ts`
    : fileName;
  return (
    fixedFiles.has(tested) ||
    commandsFileName.test(tested) ||
    readContractName(tested) !== null
  );
}
