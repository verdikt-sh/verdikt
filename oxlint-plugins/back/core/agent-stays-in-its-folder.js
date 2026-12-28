import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { hasFolder, segments, toPosix } from "../../kit/paths.js";

const registry =
  "packages/core/src/modules/agent-provider/agent-provider.module.ts";
const accountsRegistry =
  "packages/core/src/modules/agent-account/agent-account.module.ts";
const ACCOUNTS_SUFFIX = "-account";
const catalogue =
  "packages/core/src/modules/agent-provider/domain/agent/agent.catalog.ts";
const SPEC = /\.spec\.[cm]?[jt]sx?$/;
const coreModules = "@repo/core/modules/";
const coreModulesFolder = "packages/core/src/modules/";
const importedModule =
  /import \{ (\w+) \} from "@repo\/core\/modules\/([^/"]+)\/\2\.module"/g;
const registries = new Map();

export const agentStaysInItsFolder = {
  id: "agent-stays-in-its-folder",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let only `agent-provider.module.ts` and the catalogue beside it import the module of a coding agent they register, so what differs from one agent to the next stays in the folder of that agent and is read through `AgentProviderPort` (ADR-0335).",
    },
    schema: [],
    messages: {
      vendor:
        "`{{source}}` belongs to the module of one coding agent, `{{module}}`, and only `agent-provider.module.ts` and `agent.catalog.ts` import it. Ask `AgentProviderService` for the agent and read the capability you need on it. When the port has no capability for it, add one there and give it in the folder of the agent (ADR-0335).",
      accounts:
        "`{{source}}` belongs to the accounts of one coding agent, and only `agent-account.module.ts` imports it. Ask `AgentAccountService` instead (ADR-0335).",
    },
  },
  create(context) {
    const filename = toPosix(context.filename);
    if (
      filename.endsWith(registry) ||
      filename.endsWith(catalogue) ||
      SPEC.test(filename) ||
      hasFolder(filename, "test-utils")
    )
      return {};
    const agents = registeredAgents(filename);
    const own = moduleOfFile(filename);
    return moduleSourceVisitors((node, source) => {
      const module = moduleOfSource(filename, source);
      if (module === null || module === own) return;
      if (ownerOfAccounts(module, agents) !== null) {
        if (filename.endsWith(accountsRegistry)) return;
        context.report({ node, messageId: "accounts", data: { source } });
        return;
      }
      if (own !== null && module === ownerOfAccounts(own, agents)) return;
      if (!agents.has(module)) return;
      context.report({ node, messageId: "vendor", data: { source, module } });
    });
  },
};

function ownerOfAccounts(module, agents) {
  if (!module.endsWith(ACCOUNTS_SUFFIX)) return null;
  const name = module.slice(0, -ACCOUNTS_SUFFIX.length);
  return (
    [...agents].find(
      (agent) => agent === name || agent.startsWith(`${name}-`),
    ) ?? null
  );
}

function moduleOfFile(filename) {
  const at = filename.lastIndexOf(coreModulesFolder);
  return at === -1
    ? null
    : (segments(filename.slice(at + coreModulesFolder.length))[0] ?? null);
}

function moduleOfSource(filename, source) {
  if (source.startsWith(coreModules))
    return segments(source.slice(coreModules.length))[0] ?? null;
  if (!source.startsWith("./") && !source.startsWith("../")) return null;
  return moduleOfFile(toPosix(resolve(dirname(filename), source)));
}

function registeredAgents(filename) {
  const file = findRegistry(filename);
  if (file === null) return new Set();
  const { mtimeMs } = statSync(file);
  const kept = registries.get(file);
  if (kept?.mtimeMs === mtimeMs) return kept.agents;
  const source = readFileSync(file, "utf8");
  const agents = new Set(
    [...source.matchAll(importedModule)].flatMap(([, imported, module]) =>
      module !== undefined && source.includes(`module: ${imported},`)
        ? [module]
        : [],
    ),
  );
  registries.set(file, { mtimeMs, agents });
  return agents;
}

function findRegistry(filename) {
  let folder = dirname(resolve(filename));
  while (folder !== dirname(folder)) {
    const file = join(folder, registry);
    if (existsSync(file)) return file;
    folder = dirname(folder);
  }
  return null;
}
