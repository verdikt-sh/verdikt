import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { focusSession } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  comeToTheFront,
  openApp,
  openOrganization,
  organizationCard,
} from "./server-screen.js";
import { openSessionView } from "./session-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const SOLO_TITLE = "Tidy the notes";
const ORGANIZATION_TITLE = "Throttle the tokens";
const SOLO_SENTENCE = "the notes repository has no test command";
const ORGANIZATION_SENTENCE = "pnpm test:one ignores the file filter";
const OFFLINE_SENTENCE = "the lint rule does not say which file failed";
const A_SERVER_AND_TWO_TASKS = 240_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function connectIn(
  app: ElectronApplication,
  { page, server }: { page: Page; server: RealServer },
): Promise<void> {
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(organizationCard(page)).toBeVisible();
  await leaveSettings(page);
  await expect(syncStatus(page)).toHaveText("Synced");
}

function serverBanner(page: Page, server: RealServer): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: `Can't reach ${new URL(server.origin).host}.` });
}

async function startSession(
  app: ElectronApplication,
  { page, title }: { page: Page; title: string },
): Promise<void> {
  const created = await createTask(app, page, title);
  await openSessionView(page, created, title);
  await expectTerminalText(page, "fake claude");
}

async function reportFriction(page: Page, sentence: string): Promise<void> {
  await focusSession(page);
  await page.keyboard.type(`shell "$VERDIKT_COMMAND" friction "${sentence}"`);
  await page.keyboard.press("Enter");
  await expectTerminalText(page, "Friction reported.");
}

async function sentencesOf(server: RealServer): Promise<string[]> {
  return rowsOf(await server.dump(), "friction")
    .map((row) => String(row.sentence))
    .toSorted();
}

test("the friction of an organization task reaches its server, the friction of a solo task never does, and one reported while the server is down arrives once it is back", async () => {
  test.setTimeout(A_SERVER_AND_TWO_TASKS);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");

    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await startSession(app, { page, title: SOLO_TITLE });
      await reportFriction(page, SOLO_SENTENCE);

      await connectIn(app, { page, server });
      await startSession(app, { page, title: ORGANIZATION_TITLE });
      await reportFriction(page, ORGANIZATION_SENTENCE);

      await expect
        .poll(() => sentencesOf(server))
        .toEqual([ORGANIZATION_SENTENCE]);

      await server.stop();
      await reportFriction(page, OFFLINE_SENTENCE);
      await comeToTheFront(page);
      const banner = serverBanner(page, server);
      await expect(banner).toBeVisible();
      await server.restart();
      await banner.getByRole("button", { name: "Retry" }).click();
      await expect(banner).toHaveCount(0);

      await expect
        .poll(() => sentencesOf(server))
        .toEqual([OFFLINE_SENTENCE, ORGANIZATION_SENTENCE].toSorted());
    });

    const [friction] = rowsOf(await server.dump(), "friction").filter(
      (row) => row.sentence === ORGANIZATION_SENTENCE,
    );
    expect(friction).toMatchObject({
      repo_name: expect.any(String),
      model: expect.any(String),
    });
  });
});
