import { suite } from "../../kit/cases.js";
import { handlerWritesOneRepository as rule } from "./handler-writes-one-repository.js";

const file =
  "/work/verdikt/packages/core/src/modules/tasks/commands/archive-task/archive-task.command-handler.ts";
const twoWrites =
  /ArchiveTaskCommandHandler writes through `tasks` and `boards`/;

function handler(...body) {
  return [
    "export class ArchiveTaskCommandHandler {",
    "  constructor(",
    "    private readonly tasks: TaskRepositoryPort,",
    "    private readonly boards: BoardRepository,",
    "    private readonly clock: ClockPort,",
    "  ) {}",
    "  async execute(command) {",
    ...body.map((line) => `    ${line}`),
    "  }",
    "}",
  ].join("\n");
}

suite(rule, {
  accepts: [
    {
      title: "the handler writes the task and reads the board",
      file,
      source: handler(
        "const board = await this.boards.getById(command.boardId);",
        "const others = await this.boards.findAll();",
        "await this.tasks.save(task);",
      ),
    },
    {
      title: "the handler writes the task twice",
      file,
      source: handler(
        "await this.tasks.save(task);",
        "await this.tasks.delete(old);",
      ),
    },
    {
      title: "the handler calls an injected port that is no repository",
      file,
      source: handler("await this.tasks.save(task);", "this.clock.tick();"),
    },
    {
      title: "a service that is no command handler writes two repositories",
      file: "/work/verdikt/packages/core/src/modules/tasks/tasks.service.ts",
      source: handler(
        "await this.tasks.save(task);",
        "await this.boards.save(board);",
      ),
    },
  ],
  rejects: [
    {
      title: "a server handler writes two repositories",
      file: "/work/verdikt/apps/server/src/tasks/commands/archive-task/archive-task.command-handler.ts",
      source: handler(
        "await this.tasks.save(task);",
        "await this.boards.save(board);",
      ),
      problems: [{ says: twoWrites }],
    },
    {
      title: "the handler saves the task and the board",
      file,
      source: handler(
        "await this.tasks.save(task);",
        "await this.boards.save(board);",
      ),
      problems: [{ says: twoWrites, line: 1, column: 14 }],
    },
    {
      title:
        "the handler archives the task through a named method and deletes the board",
      file,
      source: handler(
        "await this.tasks.archive(task, now);",
        "if (empty) { await this.boards.delete(board); }",
      ),
      problems: [{ says: twoWrites }],
    },
  ],
});
