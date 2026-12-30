import { suite } from "../../kit/cases.js";
import { onlyWiringImportsConcreteAdapters as rule } from "./only-wiring-imports-concrete-adapters.js";

const importModelAdapter = `import { ClaudeModelAdapter } from "@repo/core/modules/agents/adapters/model/claude-model.adapter";`;

suite(rule, {
  accepts: [
    {
      title: "the Nest module binds the adapter to its token",
      file: "packages/core/src/modules/agents/agents.module.ts",
      source: `${importModelAdapter}\nexport const providers = [ClaudeModelAdapter];`,
    },
    {
      title: "the runner assembles a part that runs outside Nest",
      file: "packages/core/src/modules/agents/agents.runner.ts",
      source: `${importModelAdapter}\nnew ClaudeModelAdapter();`,
    },
    {
      title: "a unit spec builds the adapter directly",
      file: "packages/core/src/modules/agents/agents.service.spec.ts",
      source: `${importModelAdapter}\nnew ClaudeModelAdapter();`,
    },
    {
      title: "an integration spec builds the adapter directly",
      file: "packages/core/src/modules/agents/agents.integration-spec.ts",
      source: `${importModelAdapter}\nnew ClaudeModelAdapter();`,
    },
    {
      title: "an end-to-end spec of an app builds the adapter directly",
      file: "apps/server/test/agents.e2e-spec.ts",
      source: `${importModelAdapter}\nnew ClaudeModelAdapter();`,
    },
    {
      title: "a test helper picks the adapter a spec runs on",
      file: "packages/core/src/test-utils/database-under-test.ts",
      source: `${importModelAdapter}\nexport const model = () => new ClaudeModelAdapter();`,
    },
    {
      title: "a test fixture nested under test-utils builds the adapter",
      file: "packages/core/src/test-utils/note/note.fixture.ts",
      source: `${importModelAdapter}\nnew ClaudeModelAdapter();`,
    },
    {
      title: "an adapter decorates another adapter",
      file: "packages/core/src/modules/agents/adapters/model/retrying-model.adapter.ts",
      source: `import { ClaudeModelAdapter } from "./claude-model.adapter";
export class RetryingModelAdapter { constructor(private readonly inner: ClaudeModelAdapter) {} }`,
    },
    {
      title: "a service asks for the port token and type",
      file: "packages/core/src/modules/agents/agents.service.ts",
      source: `import { MODEL_PORT, type ModelPort } from "@repo/core/modules/agents/adapters/model/model.port";
export class AgentsService { constructor(readonly model: ModelPort) {} }
export const token = MODEL_PORT;`,
    },
    {
      title: "an explicit extension is left alone",
      file: "packages/core/src/modules/agents/agents.service.ts",
      source: 'import seed from "./fixtures/seed.adapter.ts";',
    },
  ],
  rejects: [
    {
      title: "a service re-exports an adapter and loads another later",
      file: "packages/core/src/modules/agents/agents.service.ts",
      source: `export { ClaudeModelAdapter } from "./adapters/model/claude-model.adapter";
export const later = () => import("./adapters/model/retrying-model.adapter");`,
      problems: [
        { says: /claude-model\.adapter/, line: 1 },
        { says: /retrying-model\.adapter/, line: 2 },
      ],
    },
    {
      title: "a lib file merely named test-utils imports the adapter",
      file: "packages/core/src/libs/test-utils.ts",
      source: `${importModelAdapter}\nexport const model = new ClaudeModelAdapter();`,
      problems: [{ says: /test-utils\.ts.*claude-model\.adapter/s }],
    },
    {
      title: "a module service imports the adapter through the package alias",
      file: "packages/core/src/modules/agents/agents.service.ts",
      source: `${importModelAdapter}\nexport class AgentsService {}`,
      problems: [
        {
          says: /agents\.service\.ts.*claude-model\.adapter/s,
          line: 1,
          column: 1,
        },
      ],
    },
    {
      title: "an app service imports an adapter through the tilde alias",
      file: "apps/server/src/flows/flows.service.ts",
      source: `import type { CronSchedulerAdapter } from "~/flows/cron-scheduler.adapter";
export class FlowsService {}`,
      problems: [{ says: /@Inject\(<CAPABILITY>_PORT\)/ }],
    },
    {
      title: "a command handler reaches two adapters through relative paths",
      file: "packages/core/src/modules/agents/commands/start-agent/start-agent.handler.ts",
      source: `import { ClaudeModelAdapter } from "../../adapters/model/claude-model.adapter";
import { RetryingModelAdapter } from "../../adapters/model/retrying-model.adapter";
export class StartAgentHandler {}`,
      problems: [
        { says: /claude-model\.adapter/, line: 1 },
        { says: /retrying-model\.adapter/, line: 2 },
      ],
    },
  ],
});
