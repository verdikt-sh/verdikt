import { suite } from "../../kit/cases.js";
import { inServer } from "./server-sandbox.js";
import { writeOnlyInRepository as rule } from "./write-only-in-repository.js";

const writes =
  /^`\.(insertInto|updateTable|deleteFrom|mergeInto)\(\)` writes a table outside a repository/;

suite(rule, {
  accepts: [
    {
      title: "a repository inserts, updates and deletes rows",
      file: inServer("accounts/database/member.repository.ts"),
      source:
        'await db.insertInto("member").values(row).execute();\nawait db.updateTable("member").set(row).execute();\nawait db.deleteFrom("member").execute();',
    },
    {
      title: "a query handler reads a table",
      file: inServer("sync/queries/pull-changes/pull-changes.query-handler.ts"),
      source: 'await db.selectFrom("task").selectAll().execute();',
    },
    {
      title: "a spec seeds a table",
      file: inServer(
        "conversations/commands/append-conversation-chunk/append-conversation-chunk.command-handler.spec.ts",
      ),
      source: 'await db.insertInto("conversation_copy").values(row).execute();',
    },
    {
      title: "a file outside the server",
      file: "/work/verdikt/packages/core/src/modules/task/task.service.ts",
      source: 'await db.deleteFrom("task").execute();',
    },
  ],
  rejects: [
    {
      title: "a command handler writes a table itself",
      file: inServer(
        "accounts/commands/remove-member/remove-member.command-handler.ts",
      ),
      source:
        'await db.deleteFrom("member").where("id", "=", id).execute();\nawait db.updateTable("device").set({ revokedAt }).execute();',
      problems: [
        { says: writes, line: 1, column: 7 },
        { says: writes, line: 2, column: 7 },
      ],
    },
    {
      title: "a service inserts and merges rows",
      file: inServer("load/load.service.ts"),
      source:
        'await trx.insertInto("member_load_hour").values(rows).execute();\nawait trx.mergeInto("member_load_hour").using("x", "a", "b").execute();',
      problems: [{ says: writes }, { says: writes }],
    },
  ],
});
