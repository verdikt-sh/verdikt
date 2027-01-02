import { expect, type Locator, type Page, test } from "@playwright/test";

import { pretendDesktopShell } from "./desktop-bridge";

const fire = (page: Page, type: "blur" | "focus") =>
  page.evaluate((event) => {
    window.dispatchEvent(new Event(event));
  }, type);

const loading = (page: Page) => page.getByRole("status", { name: "Loading" });

const animationName = (icon: Locator) =>
  icon.evaluate((svg) => getComputedStyle(svg).animationName);

const running = (page: Page) =>
  page.evaluate(() => document.getAnimations().length);

for (const { reducedMotion, moving } of [
  { reducedMotion: "no-preference", moving: "spin" },
  { reducedMotion: "reduce", moving: "pulse" },
] as const) {
  test.describe(`with reduced motion set to ${reducedMotion}`, () => {
    test.use({ reducedMotion });

    test("the loading indicator stands still, still shown, while the window is not focused", async ({
      page,
    }) => {
      await pretendDesktopShell(page);
      await page.goto("/");
      const icon = loading(page).locator("svg");
      await expect.poll(() => animationName(icon)).toBe(moving);

      await fire(page, "blur");
      expect(await animationName(icon)).toBe("none");
      await expect.poll(() => running(page)).toBe(0);
      await expect(icon).toBeVisible();
      await expect(icon).toHaveCSS("opacity", "1");

      await fire(page, "focus");
      expect(await animationName(icon)).toBe(moving);
    });
  });
}

test("an animation that ends keeps running while the window is not focused", async ({
  page,
}) => {
  await page.goto("/");
  await fire(page, "blur");

  const ended = await page.evaluate(async () => {
    const box = document.createElement("div");
    box.style.animation = "appear 50ms";
    document.body.append(box);
    await Promise.all(box.getAnimations().map(({ finished }) => finished));
    return box.getAnimations().length;
  });

  expect(ended).toBe(0);
});
