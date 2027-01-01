import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  installHostClientProbe,
  probedTeamBoard,
  probedTeamDocument,
  probedTeamTask,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization } from "./server-screen.js";
import { leaveSettings, memberOf, OWNER, syncStatus } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const TITLE = "Shard the token store";
const PLAN = ["# The plan", "", "We shard the store by key.", ""].join("\n");
const TASK_ID = randomUUID();
const DOCUMENT_ID = randomUUID();
const SAM_MAC = randomUUID();
const TWO_MEMBERS_IN_A_WHILE = 120_000;

useRealPostgres();

async function samShares(server: RealServer, token: string): Promise<void> {
  const now = new Date().toISOString();
  const row = {
    visibility: "organization",
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const contentHash = await server.uploadAs(token, PLAN);
  await server.pushAs(token, SAM_MAC, [
    {
      id: 1,
      name: "task.save",
      args: {
        ...row,
        id: TASK_ID,
        title: TITLE,
        repoName: "verdikt",
        branch: "feat/shard",
        position: 1,
        state: "on",
        pinned: false,
        archivedAt: null,
        archivedDocuments: null,
      },
    },
    {
      id: 2,
      name: "document.save",
      args: {
        ...row,
        id: DOCUMENT_ID,
        taskId: TASK_ID,
        path: "plan.md",
        contentHash,
        size: Buffer.byteLength(PLAN),
      },
    },
  ]);
}

test("a task and a document another member pushes to a real server reach my board, the task the board opens and the document's content", async () => {
  test.setTimeout(TWO_MEMBERS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    const samToken = await server.accept(
      await server.createInvitation(ownerToken),
      MEMBER,
    );

    await withApp(test.info().outputPath("owner-data"), async (app) => {
      const page = await openApp(app, "light");
      await installHostClientProbe(page, test.info().outputPath("probe"));
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");

      await samShares(server, samToken);

      const sam = memberOf(await server.dump(), MEMBER.email);
      await expect
        .poll(async () => (await probedTeamBoard(page)).cards)
        .toContainEqual(
          expect.objectContaining({
            taskId: TASK_ID,
            memberId: sam,
            title: TITLE,
            documents: expect.objectContaining({ count: 1 }),
          }),
        );
      expect((await probedTeamBoard(page)).members).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: sam, you: false }),
          expect.objectContaining({ you: true }),
        ]),
      );
      expect(await probedTeamTask(page, TASK_ID)).toMatchObject({
        task: { taskId: TASK_ID, title: TITLE, branch: "feat/shard" },
        member: { id: sam },
        documents: [
          {
            id: DOCUMENT_ID,
            path: "plan.md",
            size: Buffer.byteLength(PLAN),
            openComments: 0,
          },
        ],
      });
      expect(
        await probedTeamDocument(page, { taskId: TASK_ID, path: "plan.md" }),
      ).toMatchObject({
        kind: "markdown",
        size: Buffer.byteLength(PLAN),
        content: PLAN,
        tooLarge: false,
      });
    });
  });
});
