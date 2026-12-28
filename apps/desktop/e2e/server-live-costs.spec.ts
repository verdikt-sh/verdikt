import { expect, type Locator, type Page, test } from "@playwright/test";

import { shortcut, sendKeys } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { openTaskView } from "./new-task-screen.js";
import { connectAs } from "./picked-up-task-screen.js";
import {
  ORGANIZATION,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  comeToTheFront,
  insightsRow,
  moveToOrganization,
  openApp,
  reopenApp,
} from "./server-screen.js";
import { OWNER } from "./sync-screen.js";

const MEMBER = { email: "sam@northwind.dev", password: "member-password-1" };
const PRICING = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const TITLE = "Pricing page";
const TWO_APPS_IN_A_WHILE = 240_000;
const PULLED = { timeout: 45_000 };

useRealPostgres();

function main(page: Page): Locator {
  return page.getByRole("main", { name: "Insights" });
}

function total(page: Page): Locator {
  return main(page).getByRole("group", { name: "Total" });
}

async function openCosts(page: Page): Promise<void> {
  await insightsRow(page).click();
  const tab = main(page).getByRole("tab", { name: "Costs" });
  await expect(total(page).or(tab).first()).toBeVisible();
  if ((await tab.count()) > 0) {
    await tab.click();
  }
}

async function groupBy(page: Page, option: string): Promise<void> {
  await main(page)
    .getByRole("button", { name: /^Group by/u })
    .click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("on a real server, an owner reads the cost and the label of a member's task, and still reads them once the server is down", async () => {
  test.setTimeout(TWO_APPS_IN_A_WHILE);
  await withRealServer(async (server) => {
    const ownerToken = await server.createOwner(OWNER);
    await server.accept(await server.createInvitation(ownerToken), MEMBER);

    await withApp(
      test.info().outputPath("sam", "user-data"),
      async (sam) => {
        const samPage = await reopenApp(sam);
        await openTaskView(samPage, PRICING);
        await sendKeys(sam, shortcut("label-task"));
        const picker = samPage.getByRole("dialog", {
          name: "Labels of the task",
        });
        await expect(picker.getByRole("combobox")).toBeFocused();
        await samPage.keyboard.type("client=acme");
        await samPage.keyboard.press("Enter");
        await expect(picker).toBeHidden();
        await connectAs(sam, samPage, server, MEMBER);
        await moveToOrganization(samPage, {
          title: TITLE,
          organization: ORGANIZATION,
        });
        await openCosts(samPage);
        await expect(total(samPage)).toContainText("$4.00");

        await withApp(test.info().outputPath("me", "user-data"), async (me) => {
          const page = await openApp(me, "light");
          await connectAs(me, page, server, OWNER);
          await comeToTheFront(page);
          await openCosts(page);
          await expect(total(page)).toContainText("$4.00", PULLED);
          await main(page).getByRole("link", { name: TITLE }).click();
          await expect(
            page.getByRole("region", { name: "Details" }),
          ).toContainText("Cost$4.00");
          await page.goBack();
          await groupBy(page, "Client");
          await expect(main(page).getByText("acme")).toBeVisible();

          await server.stop();
          await expect(main(page).getByText(/as of/u)).toBeVisible(PULLED);
          await expect(total(page)).toContainText("$4.00");
        });
      },
      {
        seed: [{ id: PRICING, title: TITLE }],
        costs: {
          spent: [
            {
              taskId: PRICING,
              sessionId: "0193f5a0-7c1e-7a00-8000-0000000000b1",
              usd: 4,
            },
          ],
        },
      },
    );
  });
});
