import { expect, test } from "@playwright/test";

import { loseHost, pretendDesktopShell } from "./desktop-bridge";

test("in a browser, the home page says no host is connected", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.getByText("No host connected")).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
  await expect(
    page.getByRole("complementary", { name: "Sidebar" }),
  ).toHaveCount(0);
});

test("in the desktop shell, every screen sits between the sidebar and the right panel", async ({
  page,
}) => {
  await pretendDesktopShell(page);
  await page.goto("/missing");

  await expect(page.getByText("Page not found")).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Sidebar" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveText(
    "New taskArchivedFlowsAutomationsInsights",
  );
  await expect(
    page.getByRole("complementary", { name: "Task panel" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);
});

test("in the desktop shell, the home page waits for the host with the loading indicator", async ({
  page,
}) => {
  await pretendDesktopShell(page);
  await page.goto("/");

  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(page.getByText("No host connected")).toHaveCount(0);
});

test("in the desktop shell, a first start that takes longer than usual says so", async ({
  page,
}) => {
  await page.clock.install();
  await pretendDesktopShell(page);
  await page.goto("/");
  const slow = page.getByText("Verdikt is taking longer than usual to start…");

  await page.clock.runFor(9000);
  await expect(slow).toHaveCount(0);
  await page.clock.runFor(1000);

  await expect(slow).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
});

test("in the desktop shell, an unknown path says the page is not found", async ({
  page,
}) => {
  await pretendDesktopShell(page);
  await page.goto("/missing");

  await expect(page.getByText("Page not found")).toBeVisible();
});

test("in the desktop shell, a lost host shows an error whose Restart asks the app and waits for the host", async ({
  page,
}) => {
  await pretendDesktopShell(page);
  await page.goto("/");
  await page.evaluate(() => {
    const requests: unknown[] = [];
    Reflect.set(globalThis, "pageRequests", requests);
    window.addEventListener("message", (event) => {
      requests.push(Reflect.get(Object(event.data), "type"));
    });
  });

  await loseHost(page);

  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "Verdikt stopped unexpectedly several times.",
  );
  await alert.getByRole("button", { name: "Restart" }).click();

  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Restarting…")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(globalThis, "pageRequests")))
    .toContain("verdikt:host-restart-request");
});

test("in the desktop shell, a sidebar whose tasks cannot be read says so in a line, with no tree and no second alert", async ({
  page,
}) => {
  await pretendDesktopShell(page);
  await page.goto("/");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar).toBeVisible();

  await loseHost(page);

  await expect(sidebar.getByText("Tasks could not be loaded.")).toBeVisible();
  await expect(sidebar.getByRole("tree")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(1);
});
