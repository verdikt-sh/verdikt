import { hasFolder } from "../../kit/paths.js";

const AGENT = /claude|codex(?!ml)|\bgrok/i;
const SHIPPED =
  /\/(?:apps\/(?:web|desktop|server)|packages\/(?:core|host|sdk|server-contract|db|logging))\/src\//;
const SCREENS = /\/(?:apps\/web|packages\/sdk)\/src\//;
const SPEC = /\.spec\.[cm]?[jt]sx?$/;
const TEST_FOLDERS = ["__tests__", "test-utils", "e2e", "test"];

const CORE = String.raw`/packages/core/src/modules/`;

export const NAMES_ALLOWED = [
  {
    files: String.raw`${CORE}(?:claude-code|codex|grok|(?:claude|codex|grok)-account)/`,
    reason: "the module of one agent speaks of that agent",
  },
  {
    files: String.raw`${CORE}agent-provider/(?:agent-provider\.module|domain/agent/agent\.catalog)\.ts$`,
    reason: "the two lines that register an agent",
  },
  {
    files: String.raw`/packages/core/src/libs/paths/data-path\.ts$|${CORE}app-storage/domain/app-storage/data-path-uses\.catalog\.ts$`,
    reason:
      "the folders already on the disks of users, which carry the name of the agent they are for",
  },
  {
    files: String.raw`/apps/web/src/lib/agents\.ts$`,
    reason: "the ids and the search words the screens share",
  },
  {
    files: String.raw`/apps/web/src/lib/sent-kinds\.ts$`,
    reason: "the session file only Grok keeps, named to who sends it",
  },
  {
    files: String.raw`/apps/web/src/lib/settings-section\.ts$`,
    reason: "an old address of the settings, which still opens them",
  },
  {
    files: String.raw`/apps/web/src/features/settings/lib/(?:sent-kinds|stored-item-words)\.ts$`,
    reason: "what one agent alone keeps, or alone cannot do yet",
  },
  {
    files: String.raw`/packages/sdk/src/agent-(?:provider|account)\.commands\.ts$`,
    reason: "the words a command is searched by, and an example that runs",
  },
  {
    files: String.raw`${CORE}flow/domain/(?:flow/flow-format\.catalog|services/workflow-step/workflow-step\.domain-service)\.ts$`,
    reason: "a `workflow:` step runs a workflow of Claude Code",
  },
  {
    files: String.raw`${CORE}(?:skill/adapters|session/adapters/agent-plugin)/`,
    reason: "plugins are written in the format of Claude Code",
  },
  {
    files: String.raw`/packages/core/src/(?:libs/process/shell-environment|modules/shell-environment/shell-environment\.service)\.ts$`,
    reason: "the variables and the folder an agent itself names",
  },
  {
    files: String.raw`${CORE}(?:process/adapters/process-registry|load/domain/services/load-group)/`,
    reason: "the owner of a process, kept on the device under this name",
  },
  {
    files: String.raw`${CORE}preference/domain/preference/preference\.catalog\.ts$`,
    reason: "a value kept before agents had names",
  },
  {
    files: String.raw`${CORE}pty/adapters/pty/fake-pty\.adapter\.ts$`,
    reason: "a fake device, on which an agent is installed",
  },
  {
    files: String.raw`/packages/db/src/postgres/migrations/`,
    reason: "a migration that ran is not written again",
  },
  {
    files: String.raw`/packages/logging/src/scrub\.ts$`,
    reason: "words that are never a secret",
  },
];

const ALLOWED = NAMES_ALLOWED.map(({ files }) => new RegExp(files));

export const agentIsNotNamed = {
  id: "agent-is-not-named",
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse the name of one coding agent in the texts, and in the screens in the names of things too, outside a short list of files that each say why, so nothing assumes which agent runs (ADR-0335).",
    },
    schema: [],
    messages: {
      named:
        "`{{text}}` names one coding agent, but another one may be running. Show the name of the agent really used (`useAgentLabel(session.agent)` in a screen, its description in the core), or write `the agent` when it is not known. When the fact is about that agent alone, add the file and the reason to `NAMES_ALLOWED` in `oxlint-plugins/shared/style/agent-is-not-named.js` (ADR-0335).",
    },
  },
  create(context) {
    const { filename } = context;
    if (
      !SHIPPED.test(filename) ||
      SPEC.test(filename) ||
      TEST_FOLDERS.some((folder) => hasFolder(filename, folder)) ||
      ALLOWED.some((files) => files.test(filename))
    ) {
      return {};
    }
    const check = (node, text) => {
      if (AGENT.test(text)) {
        const shown = text.trim().replaceAll(/\s+/g, " ").slice(0, 60);
        context.report({ node, messageId: "named", data: { text: shown } });
      }
    };
    const checkName = (node) => {
      if (SCREENS.test(filename)) check(node, node.name);
    };
    return {
      Literal(node) {
        if (typeof node.value === "string" && !isImported(node)) {
          check(node, node.value);
        }
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
      JSXText(node) {
        check(node, node.value);
      },
      Identifier: checkName,
      JSXIdentifier: checkName,
    };
  },
};

function isImported(node) {
  return (
    node.parent?.source === node || node.parent?.type === "ImportExpression"
  );
}
