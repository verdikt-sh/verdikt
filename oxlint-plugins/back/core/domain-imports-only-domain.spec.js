import { suite } from "../../kit/cases.js";
import { domainImportsOnlyDomain as rule } from "./domain-imports-only-domain.js";

const core = (path) => `/repo/packages/core/src/modules/${path}`;
const aggregate = core("task/domain/task/task.aggregate.ts");

const outward = (source, what) =>
  new RegExp(`^\`${source.replaceAll(".", "\\.")}\` is ${what}, and a file`);

suite(rule, {
  accepts: [
    {
      title: "the module's own domain, a lib and an outside library",
      file: aggregate,
      source:
        'import { Entity } from "@repo/core/libs/ddd/entity.base";\nimport type { TaskState } from "@repo/core/modules/task/domain/task/task.types";\nimport { z } from "zod";',
    },
    {
      title: "an event and the exceptions of another module",
      file: core(
        "task/domain/services/task-order/task-order.domain-service.ts",
      ),
      source:
        'import { PtyExitedEvent } from "@repo/core/modules/pty/events/pty-exited/pty-exited.event";\nimport { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";',
    },
    {
      title: "a relative import inside the domain",
      file: aggregate,
      source: 'import type { TaskState } from "./task.types";',
    },
    {
      title: "a domain spec, which may build what it needs from anywhere",
      file: core("task/domain/task/task.aggregate.spec.ts"),
      source:
        'import { buildTask } from "@repo/core/modules/task/services/task-build/task-build.service";',
    },
    {
      title: "the layout of the variant folders, which core, host and UI share",
      file: core("flow/domain/flow-run/step-runs/step-runs.entity.ts"),
      source: 'import { variantDirOf } from "@repo/sdk/variant-path";',
    },
    {
      title: "the grammar of a label, which core, host and UI share",
      file: core("label/domain/label-set/label-set.aggregate.ts"),
      source: 'import { readLabelParts } from "@repo/sdk/label";',
    },
    {
      title: "the patterns a custom rule refuses, which core and UI share",
      file: core(
        "device-storage/domain/services/rule-pattern/rule-pattern.domain-service.ts",
      ),
      source: 'import { patternRefusalOf } from "@repo/sdk/rule-pattern";',
    },
    {
      title: "the model of a step, which core, host and UI share",
      file: core(
        "flow/domain/services/step-agent/step-agent.domain-service.ts",
      ),
      source: 'import { stepModelOf } from "@repo/sdk/step-model";',
    },
    {
      title: "a service, outside the domain, reading a port and the contract",
      file: core("task/task.service.ts"),
      source:
        'import type { TaskListPort } from "@repo/core/modules/task/adapters/task-list/task-list.port";\nimport { SYNC_NAME_MAX } from "@repo/server-contract/sync.contract";',
    },
  ],
  rejects: [
    {
      title: "the module's own port",
      file: core(
        "notification/domain/services/notification-text/notification-text.domain-service.ts",
      ),
      source:
        'import type { Notification } from "@repo/core/modules/notification/adapters/notifier/notifier.port";',
      problems: [
        {
          says: outward(
            "@repo/core/modules/notification/adapters/notifier/notifier.port",
            "a port",
          ),
          line: 1,
          column: 1,
        },
      ],
    },
    {
      title: "the server contract",
      file: core(
        "conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service.ts",
      ),
      source:
        'import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";',
      problems: [{ says: /is the server contract, the wire format/ }],
    },
    {
      title: "the service of another module, even for a type",
      file: core("flow/domain/flow/flow.types.ts"),
      source:
        'import type { SessionEffort } from "@repo/core/modules/session/session.service";',
      problems: [{ says: /is a service, and a file under `domain\/`/ }],
    },
    {
      title: "a service of its own module",
      file: aggregate,
      source:
        'import { TaskOrderService } from "@repo/core/modules/task/services/task-order/task-order.service";',
      problems: [{ says: /is a service/ }],
    },
    {
      title: "an adapter, a repository and a mapper",
      file: aggregate,
      source:
        'import { FakeTaskListAdapter } from "@repo/core/modules/task/adapters/task-list/fake-task-list.adapter";\nimport { TaskRepository } from "@repo/core/modules/task/database/task/task.repository";\nimport { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";',
      problems: [
        { says: /is an adapter/, line: 1 },
        { says: /is persistence code/, line: 2 },
        { says: /is a mapper/, line: 3 },
      ],
    },
    {
      title: "a command and the module's config",
      file: aggregate,
      source:
        'import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";\nimport { TASK_LIMIT } from "@repo/core/modules/task/task.config";',
      problems: [
        { says: /is a command or query/, line: 1 },
        { says: /is a module's config, which may read the platform/, line: 2 },
      ],
    },
    {
      title: "another workspace package",
      file: aggregate,
      source:
        'import { readVisibility } from "@repo/db/synced-table/synced-table";',
      problems: [{ says: /is package `@repo\/db`/ }],
    },
    {
      title: "the UI contract, beside the one layout it shares",
      file: aggregate,
      source:
        'import { taskTitleOf } from "@repo/sdk/task-title";\nimport type { HostContract } from "@repo/sdk";',
      problems: [
        { says: /is package `@repo\/sdk`/, line: 1 },
        { says: /is package `@repo\/sdk`/, line: 2 },
      ],
    },
    {
      title: "a port reached by a relative path",
      file: core("server/domain/server/server-call.types.ts"),
      source:
        'import type { ServerAnswer } from "../../adapters/server-api/server-api.port";',
      problems: [{ says: /is a port/ }],
    },
    {
      title: "a type-only import of an adapter's exceptions",
      file: aggregate,
      source:
        'import type { PtyGoneException } from "@repo/core/modules/pty/adapters/pty/pty.exceptions";',
      problems: [{ says: /is an adapter/ }],
    },
  ],
});
