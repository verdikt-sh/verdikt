import { suite } from "../../kit/cases.js";
import { portHidesTheDatabase as rule } from "./port-hides-the-database.js";

const port =
  "/work/verdikt/packages/core/src/modules/tasks/database/task/task.repository.port.ts";
const says = (name) => new RegExp(`A port names \`${name}\` from kysely`);

suite(rule, {
  accepts: [
    {
      title: "the task port speaks in aggregates",
      file: port,
      source: `import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
export interface TaskRepositoryPort extends RepositoryPort<Task> {
  archive(task: Task, at: Date): Promise<void>;
}`,
    },
    {
      title: "a port imports a kysely helper type that is no handle",
      file: port,
      source: `import type { Selectable } from "kysely";
export type TaskRow = Selectable<TaskTable>;`,
    },
    {
      title:
        "the dialect port of the database module hands Kysely to its adapters",
      file: "/work/verdikt/packages/core/src/modules/database/adapters/database-dialect/database-dialect.port.ts",
      source: `import type { Kysely } from "kysely";
export interface DatabaseBackupRequest { db: Kysely<unknown> }`,
    },
    {
      title: "the task repository itself injects Kysely",
      file: "/work/verdikt/packages/core/src/modules/tasks/database/task/task.repository.ts",
      source: `import type { Kysely } from "kysely";
export class TaskRepository { constructor(db: Kysely<TaskTables>) {} }`,
    },
  ],
  rejects: [
    {
      title: "a port of the server takes a transaction",
      file: "/work/verdikt/apps/server/src/accounts/database/reset-link.repository.port.ts",
      source: `import type { Transaction } from "kysely";
export interface ResetLinkRepositoryPort { revoke(trx: Transaction<AccountsTables>): Promise<void> }`,
      problems: [{ says: says("Transaction") }],
    },
    {
      title: "the task port takes a transaction",
      file: port,
      source: `import type { Transaction } from "kysely";
export interface TaskRepositoryPort { save(task: Task, trx: Transaction<TaskTables>): Promise<void> }`,
      problems: [{ says: says("Transaction"), line: 1, column: 15 }],
    },
    {
      title: "the task port exposes the connection under another name",
      file: port,
      source: `import { Kysely as Db } from "kysely";
export interface TaskRepositoryPort { db: Db<TaskTables> }`,
      problems: [{ says: says("Kysely") }],
    },
    {
      title:
        "the task port hides the handle behind the alias of its tables file",
      file: port,
      source: `import type { TaskDb } from "@repo/core/modules/tasks/database/tasks.tables";
export interface TaskRepositoryPort { db: TaskDb }`,
      problems: [
        { says: /the tables file that holds a module's database handle/ },
      ],
    },
    {
      title: "a service port reaches kysely through a namespace",
      file: "/work/verdikt/packages/core/src/modules/tasks/adapters/clock/clock.port.ts",
      source: `import type * as kysely from "kysely";
export interface ClockPort { inside(trx: kysely.ControlledTransaction<object>): void }`,
      problems: [{ says: says("ControlledTransaction") }],
    },
  ],
});
