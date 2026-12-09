import { suite } from "../../kit/cases.js";
import { importsOnlyPublicApi as rule } from "./imports-only-public-api.js";

const core = (path) => `/repo/packages/core/src/modules/${path}`;
const host = (path) => `/repo/packages/host/src/${path}`;
const server = (path) => `/repo/apps/server/src/${path}`;
const testUtils = (path) => `/repo/packages/core/src/test-utils/${path}`;

const privateFile = (source, module) =>
  new RegExp(
    `^\`${source.replaceAll(".", "\\.")}\` is private to core module \`${module}\``,
  );
const portValue = /is a port: another core module may read its types/;
const messageBetweenModules =
  /^Two core modules never exchange commands or queries/;
const appOnly = /is open to `packages\/host` and `apps\/server` only/;
const testHarness = /^`@repo\/core\/test-utils\/` is the test harness/;

suite(rule, {
  accepts: [
    {
      title: "a module reading its own adapter",
      file: core("pty/pty.module.ts"),
      source:
        'import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";',
    },
    {
      title: "a module calling the service another module exports",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { PtyService } from "@repo/core/modules/pty/pty.service";',
    },
    {
      title: "a module wiring another module, its config and its exceptions",
      file: core("terminal/terminal.module.ts"),
      source:
        'import { CorePtyModule } from "@repo/core/modules/pty/pty.module";\nimport { PTY_INPUT_MAX_CHARS } from "@repo/core/modules/pty/pty.config";\nimport { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";\n',
    },
    {
      title: "a module reacting to an event of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { PtyExitedEvent } from "@repo/core/modules/pty/events/pty-exited/pty-exited.event";',
    },
    {
      title: "a module reading the types of another module's port",
      file: core("terminal/terminal.service.ts"),
      source:
        'import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";',
    },
    {
      title: "inline type specifiers on a port",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { type LoggerPort, type LogFields } from "@repo/core/modules/logging/adapters/logger/logger.port";',
    },
    {
      title: "a type re-export from a port",
      file: core("pty/pty.service.ts"),
      source:
        'export type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";',
    },
    {
      title: "a type query on a port",
      file: core("terminal/terminal.service.ts"),
      source:
        'type Port = import("@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port").TerminalPort;',
    },
    {
      title: "the host sending a command and mapping a response",
      file: host("rpc/mappers/system.mapper.ts"),
      source:
        'import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";\nimport { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";\nimport type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";\n',
    },
    {
      title: "the host starting the runner of a module",
      file: host("watchdog.ts"),
      source:
        'import { runWatchdog } from "@repo/core/modules/process/watchdog/watchdog.runner";',
    },
    {
      title: "the server sending a query",
      file: server("health/queries/get-health.controller.ts"),
      source:
        'import { GetHealthQuery } from "@repo/core/modules/health/queries/get-health/get-health.query";',
    },
    {
      title: "a spec of a module reaching a fake through the test harness",
      file: core("terminal/terminal.service.spec.ts"),
      source:
        'import { bootProcessService } from "@repo/core/test-utils/process-testing";',
    },
    {
      title: "the test harness building fakes from module internals",
      file: testUtils("process-testing.ts"),
      source:
        'import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";',
    },
    {
      title: "a relative import inside one module",
      file: core("pty/pty.module.ts"),
      source:
        'import { FakePtyAdapter } from "./adapters/pty/fake-pty.adapter";',
    },
    {
      title: "a core library",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";',
    },
    {
      title: "a file outside every package the rule covers",
      file: "/repo/apps/web/src/main.tsx",
      source:
        'import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";',
    },
    {
      title:
        "a domain reading the types and catalog of another module's domain",
      file: core("flow/domain/flow/flow.types.ts"),
      source:
        'import type { SessionEffort } from "@repo/core/modules/session/domain/session/session.types";\nimport { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.catalog";\nimport { SessionGoneException } from "@repo/core/modules/session/domain/session/session.exceptions";\n',
    },
  ],
  rejects: [
    {
      title: "an internal service of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";',
      problems: [
        {
          says: /is private to core module `pty`[^]*a domain imports no port \(`domain-imports-only-domain`\)\.$/,
        },
      ],
    },
    {
      title:
        "an internal service of another module, from a spec that gets pointed at the test harness",
      file: core("terminal/terminal.service.spec.ts"),
      source:
        'import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";',
      problems: [
        {
          says: /is private to core module `pty`[^]*From a spec, build what the test needs with a helper of `@repo\/core\/test-utils\/`/,
        },
      ],
    },
    {
      title: "a service file named after another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { ProcessService } from "@repo/core/modules/pty/process.service";',
      problems: [{ says: /is private to core module `pty`/ }],
    },
    {
      title: "a runner outside its root or its runner folder, from the host",
      file: host("watchdog.ts"),
      source:
        'import { runWatchdog } from "@repo/core/modules/process/services/watchdog/watchdog.runner";',
      problems: [{ says: /is private to core module `process`/ }],
    },
    {
      title: "another module's adapter",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";',
      problems: [
        {
          says: privateFile(
            "@repo/core/modules/pty/adapters/pty/fake-pty.adapter",
            "pty",
          ),
        },
      ],
    },
    {
      title: "the type of another module's adapter",
      file: core("terminal/terminal.service.ts"),
      source:
        'import type { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";',
      problems: [{ says: /is private to core module `pty`/ }],
    },
    {
      title: "the token of another module's port",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { PTY_RUNTIME_PORT } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";',
      problems: [{ says: portValue }],
    },
    {
      title: "a port with one value specifier among types",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { LOGGER, type LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";',
      problems: [{ says: portValue }],
    },
    {
      title: "a port imported by the host for its token",
      file: host("main.ts"),
      source:
        'import { PTY_PROCESS_LINK } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";',
      problems: [{ says: portValue }],
    },
    {
      title: "a dynamic import of another module's port",
      file: core("terminal/terminal.service.ts"),
      source:
        'const port = await import("@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port");',
      problems: [{ says: portValue }],
    },
    {
      title: "a command of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { ResizePtyCommand } from "@repo/core/modules/pty/commands/resize-pty/resize-pty.command";',
      problems: [{ says: messageBetweenModules }],
    },
    {
      title: "a query of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";',
      problems: [{ says: messageBetweenModules }],
    },
    {
      title: "the runner of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { createPtyRunner } from "@repo/core/modules/pty/pty.runner";',
      problems: [{ says: appOnly }],
    },
    {
      title: "the response dto of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";',
      problems: [{ says: messageBetweenModules }],
    },
    {
      title: "a command handler from the host",
      file: host("rpc/host.router.ts"),
      source:
        'import { OpenTerminalCommandHandler } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command-handler";',
      problems: [{ says: /is private to core module `terminal`/ }],
    },
    {
      title: "an adapter from the host composition root",
      file: host("host.module.ts"),
      source:
        'import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";',
      problems: [{ says: /is private to core module `database`/ }],
    },
    {
      title: "a client from the host watchdog",
      file: host("watchdog.ts"),
      source:
        'import { PsProcessTableClient } from "@repo/core/modules/process/adapters/process/ps-process-table.client";',
      problems: [{ says: /is private to core module `process`/ }],
    },
    {
      title: "an adapter from the server composition root",
      file: server("app.module.ts"),
      source:
        'import { PinoLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/pino-logger.adapter";',
      problems: [{ says: /is private to core module `logging`/ }],
    },
    {
      title: "a fake adapter from a server spec",
      file: server("http-logging/http-exception.filter.spec.ts"),
      source:
        'import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";',
      problems: [{ says: /is private to core module `logging`/ }],
    },
    {
      title: "the types of another module's domain, from outside a domain",
      file: core("flow/flow.service.ts"),
      source:
        'import type { SessionEffort } from "@repo/core/modules/session/domain/session/session.types";',
      problems: [{ says: /is private to core module `session`/ }],
    },
    {
      title: "an aggregate of another module, from a domain",
      file: core("flow/domain/flow/flow.types.ts"),
      source:
        'import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";',
      problems: [{ says: /is private to core module `session`/ }],
    },
    {
      title: "a mapper of another module, from a domain",
      file: core("flow/domain/flow/flow.types.ts"),
      source:
        'import { toDto } from "@repo/core/modules/session/mappers/session.types";',
      problems: [{ says: /is private to core module `session`/ }],
    },
    {
      title: "an aggregate of another module",
      file: core("pty/pty.service.ts"),
      source:
        'import { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";',
      problems: [{ says: /is private to core module `terminal`/ }],
    },
    {
      title: "a repository port of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import type { SessionRepositoryPort } from "@repo/core/modules/sessions/database/session/session.repository.port";',
      problems: [{ says: /is private to core module `sessions`/ }],
    },
    {
      title: "a schema of another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { ptyFrameSchema } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";',
      problems: [{ says: /is private to core module `pty`/ }],
    },
    {
      title: "a relative import into another module",
      file: core("terminal/terminal.service.ts"),
      source:
        'import { FakePtyAdapter } from "../pty/adapters/pty/fake-pty.adapter";',
      problems: [{ says: /is private to core module `pty`/ }],
    },
    {
      title: "a re-export of another module's internals",
      file: core("terminal/terminal.service.ts"),
      source:
        'export { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";',
      problems: [{ says: /is private to core module `pty`/ }],
    },
    {
      title: "the test harness in production code of a module",
      file: core("terminal/terminal.service.ts"),
      source: 'import { pause } from "@repo/core/test-utils/terminal-testing";',
      problems: [{ says: testHarness }],
    },
    {
      title: "the test harness in production code of the server",
      file: server("app.module.ts"),
      source:
        'import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";',
      problems: [{ says: testHarness }],
    },
  ],
});
