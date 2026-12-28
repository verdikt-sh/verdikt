import { fileURLToPath } from "node:url";

import { suite } from "../../kit/cases.js";
import { agentStaysInItsFolder as rule } from "./agent-stays-in-its-folder.js";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const core = (path) => `${repo}packages/core/src/modules/${path}`;
const claude =
  'import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";';
const accounts =
  'import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";';
const codex =
  'import { CodexService } from "@repo/core/modules/codex/codex.service";';
const vendor = (module) => ({
  says: new RegExp(
    `belongs to the module of one coding agent, \`${module}\`, and only \`agent-provider\\.module\\.ts\` and \`agent\\.catalog\\.ts\` import it`,
  ),
  line: 1,
  column: 1,
});

suite(rule, {
  accepts: [
    {
      title: "the one file that registers the agents",
      file: core("agent-provider/agent-provider.module.ts"),
      source: claude,
    },
    {
      title: "the catalogue, which lists what each agent declares",
      file: core("agent-provider/domain/agent/agent.catalog.ts"),
      source:
        'import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";',
    },
    {
      title: "a spec, which plays an agent on its fakes",
      file: core("session/session.service.spec.ts"),
      source: claude,
    },
    {
      title: "the accounts of the agent, which are its own",
      file: core("claude-account/claude-account.module.ts"),
      source: claude,
    },
    {
      title: "the accounts of an agent whose module has the name of the agent",
      file: core("codex-account/codex-account.module.ts"),
      source: codex,
    },
    {
      title: "the one file that registers the accounts of each agent",
      file: core("agent-account/agent-account.module.ts"),
      source: accounts,
    },
    {
      title: "the accounts of every agent, which are the accounts of none",
      file: core("session/session.service.ts"),
      source:
        'import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";',
    },
    {
      title: "the folder of the agent itself",
      file: core("claude-code/services/claude-launch/claude-launch.service.ts"),
      source: claude,
    },
    {
      title: "a test helper, which builds an agent on its fakes",
      file: `${repo}packages/core/src/test-utils/agent-testing.ts`,
      source: claude,
    },
    {
      title: "the port and the service every other module reads",
      file: core("session/session.service.ts"),
      source:
        'import type { Agent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";\nimport { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";',
    },
    {
      title: "a module the registry reads beside the agents",
      file: core("session/session.service.ts"),
      source:
        'import { PreferenceService } from "@repo/core/modules/preference/preference.service";',
    },
    {
      title: "the registry, which is no agent",
      file: `${repo}packages/host/src/host.module.ts`,
      source:
        'import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";',
    },
  ],
  rejects: [
    {
      title: "the folder of another agent",
      file: core("codex/codex.service.ts"),
      source: claude,
      problems: [vendor("claude-code")],
    },
    {
      title: "another module",
      file: core("session/session.module.ts"),
      source: claude,
      problems: [vendor("claude-code")],
    },
    {
      title: "another module, even for a type",
      file: core("problem-report/problem-report.module.ts"),
      source:
        'import type { CodexPort } from "@repo/core/modules/codex/adapters/codex/codex.port";',
      problems: [vendor("codex")],
    },
    {
      title: "a relative import",
      file: core("session/session.service.ts"),
      source: 'import { CodexService } from "../codex/codex.service";',
      problems: [vendor("codex")],
    },
    {
      title: "the accounts of an agent, read from elsewhere",
      file: core("session/session.service.ts"),
      source: accounts,
      problems: [
        { says: /belongs to the accounts of one coding agent/, line: 1 },
      ],
    },
    {
      title: "the accounts of an agent, read by those of another",
      file: core("grok-account/grok-account.service.ts"),
      source: codex,
      problems: [vendor("codex")],
    },
    {
      title: "the accounts of an agent, read by the adapters of every agent",
      file: core(
        "agent-account/adapters/account-provider/fake-account-provider.adapter.ts",
      ),
      source:
        'import type { CodexAccountService } from "@repo/core/modules/codex-account/codex-account.service";',
      problems: [
        { says: /belongs to the accounts of one coding agent/, line: 1 },
      ],
    },
    {
      title: "the host",
      file: `${repo}packages/host/src/host.module.ts`,
      source: claude,
      problems: [vendor("claude-code")],
    },
  ],
});
