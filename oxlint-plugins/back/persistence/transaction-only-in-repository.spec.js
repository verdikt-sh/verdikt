import { suite } from "../../kit/cases.js";
import { transactionOnlyInRepository as rule } from "./transaction-only-in-repository.js";

const core = "/work/verdikt/packages/core/src/modules/tasks";
const opens = /opens a database transaction outside a repository/;
const transaction = `export async function run(db) {
  await db.transaction().execute(async (trx) => {
    await trx.deleteFrom("task").execute();
  });
}`;

suite(rule, {
  accepts: [
    {
      title: "a server repository opens a transaction",
      file: "/work/verdikt/apps/server/src/accounts/database/account.repository.ts",
      source: transaction,
    },
    {
      title: "the task repository opens a transaction",
      file: `${core}/database/task/task.repository.ts`,
      source: transaction,
    },
    {
      title: "a spec opens a transaction to hold a lock",
      file: `${core}/database/task/task.repository.spec.ts`,
      source: transaction,
    },
    {
      title: "a handler calls a repository method",
      file: `${core}/commands/archive-task/archive-task.command-handler.ts`,
      source:
        "export async function run(tasks, task) { await tasks.save(task); }",
    },
    {
      title: "a file outside packages/core",
      file: "/work/verdikt/packages/db/src/migrator/database-migrator.ts",
      source: transaction,
    },
  ],
  rejects: [
    {
      title: "a server service opens a transaction",
      file: "/work/verdikt/apps/server/src/accounts/accounts.service.ts",
      source: transaction,
      problems: [{ says: /Move this code into a \*\.repository\.ts file\.$/ }],
    },
    {
      title: "a command handler opens a transaction",
      file: `${core}/commands/archive-task/archive-task.command-handler.ts`,
      source: transaction,
      problems: [{ says: opens, line: 2, column: 9 }],
    },
    {
      title: "a service opens a controlled transaction",
      file: `${core}/tasks.service.ts`,
      source:
        "export async function run(db) { const trx = await db.startTransaction().execute(); }",
      problems: [{ says: /`\.startTransaction\(\)` opens/ }],
    },
    {
      title: "a repository port hides a transaction in a helper",
      file: `${core}/database/task/task.repository.port.ts`,
      source: "export const open = (db) => db.transaction();",
      problems: [{ says: opens }],
    },
  ],
});
