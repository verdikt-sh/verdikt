import { suite } from "../../kit/cases.js";
import { folderSpecHasATestedSuffix as rule } from "./folder-spec-has-a-tested-suffix.js";
import { plantModules } from "./module-sandbox.js";

const { inCore, inApp } = plantModules({
  modules: ["flows", "config"],
});
const source = "export const stepBudget = 12;";
const inFlows = (relative) => inCore(`flows/${relative}`);

suite(rule, {
  accepts: [
    {
      title: "an entity spec",
      file: inFlows("domain/step.entity.spec.ts"),
      source,
    },
    {
      title: "a value-object spec",
      file: inFlows("domain/timeout.vo.spec.ts"),
      source,
    },
    {
      title: "an adapter spec",
      file: inFlows("adapters/runner/runner-local.adapter.spec.ts"),
      source,
    },
    {
      title: "the time budget of an adapter, in a perf spec",
      file: inFlows("adapters/runner/runner-local.adapter.perf.spec.ts"),
      source,
    },
    {
      title: "the laws of an aggregate, in an oracle spec",
      file: inFlows("domain/step.aggregate.oracle.spec.ts"),
      source,
    },
    {
      title: "a mapper spec",
      file: inFlows("mappers/step.mapper.spec.ts"),
      source,
    },
    {
      title: "a service spec",
      file: inFlows("services/routing.service.spec.ts"),
      source,
    },
    {
      title: "a command-handler spec",
      file: inFlows("commands/start-flow.command-handler.spec.ts"),
      source,
    },
    {
      title: "a query-handler spec",
      file: inFlows("queries/flow-status.query-handler.spec.ts"),
      source,
    },
    {
      title: "a filter spec",
      file: inFlows("middleware/runner-error.filter.spec.ts"),
      source,
    },
    {
      title: "a root service spec",
      file: inFlows("flows.service.spec.ts"),
      source,
    },
    {
      title: "a source file that is not a spec",
      file: inFlows("domain/step.types.ts"),
      source,
    },
    {
      title: "a contract spec shared by the adapters of a port",
      file: inFlows("adapters/runner/runner-contract.adapter.spec.ts"),
      source,
    },
    {
      title: "the grandfathered config spec",
      file: inCore("config/config.config.spec.ts"),
      source,
    },
    {
      title: "a spec in an unknown folder",
      file: inFlows("helpers/format.spec.ts"),
      source,
    },
    {
      title: "a repository spec in an app module",
      file: inApp("flows/database/flow/flow.repository.spec.ts"),
      source,
    },
    {
      title: "a repository spec, run on every database",
      file: inFlows("database/flow/flow.repository.spec.ts"),
      source,
    },
    {
      title: "a qualified dto spec in commands/",
      file: inFlows("commands/start.request.dto.spec.ts"),
      source,
    },
  ],
  rejects: [
    {
      title: "a repository port spec",
      file: inFlows("database/flow/flow.repository.port.spec.ts"),
      source,
      problems: [
        {
          says: /covers a file suffixed `port`; `database\/` accepts specs for `repository` only/,
        },
      ],
    },
    {
      title: "a port spec",
      file: inFlows("adapters/runner/runner.port.spec.ts"),
      source,
      problems: [
        {
          says: /covers a file suffixed `port`; `adapters\/` accepts specs for `adapter`, `client`, `mapper` only.*`<capability>-contract\.adapter\.spec\.ts`/,
        },
      ],
    },
    {
      title: "a schema spec",
      file: inFlows("adapters/runner/step.schema.spec.ts"),
      source,
      problems: [{ says: /covers a file suffixed `schema`/ }],
    },
    {
      title: "a config spec under adapters/",
      file: inFlows("adapters/runner/runner.config.spec.ts"),
      source,
      problems: [{ says: /covers a file suffixed `config`/ }],
    },
    {
      title: "a types spec in domain/",
      file: inFlows("domain/step.types.spec.ts"),
      source,
      problems: [{ says: /covers a file suffixed `types`/ }],
    },
    {
      title: "an exceptions spec in domain/",
      file: inFlows("domain/step.exceptions.spec.ts"),
      source,
      problems: [{ says: /covers a file suffixed `exceptions`/ }],
    },
    {
      title: "a spec of a bare name nested under adapters/",
      file: inFlows("adapters/runner/rest/backoff.spec.ts"),
      source,
      problems: [
        {
          says: /in `flows\/adapters\/runner\/rest\/` covers a file with no suffix/,
        },
      ],
    },
    {
      title: "a qualified dto spec in queries/",
      file: inFlows("queries/flow.response.dto.spec.ts"),
      source,
      problems: [
        {
          says: /covers a file suffixed `dto`; `queries\/` accepts specs for `query-handler` only/,
        },
      ],
    },
    {
      title: "a types spec in services/",
      file: inFlows("services/routing.types.spec.ts"),
      source,
      problems: [{ says: /covers a file suffixed `types`/ }],
    },
    {
      title: "a root mapper spec",
      file: inFlows("flows.mapper.spec.ts"),
      source,
      problems: [{ says: /covers a file with the role `mapper`/ }],
    },
    {
      title: "a root tsx template spec",
      file: inFlows("flows.template.spec.tsx"),
      source,
      problems: [{ says: /covers a file with the role `template`/ }],
    },
    {
      title: "a root spec with no role",
      file: inFlows("flows.spec.ts"),
      source,
      problems: [{ says: /directly in `flows\/`, covers a file with no role/ }],
    },
    {
      title: "a tsx template spec under adapters/",
      file: inFlows("adapters/mail/templates/digest.template.spec.tsx"),
      source,
      problems: [{ says: /covers a file suffixed `template`/ }],
    },
  ],
});
