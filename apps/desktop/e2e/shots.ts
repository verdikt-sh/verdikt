import { type ElectronApplication, type Page, test } from "@playwright/test";

export async function resize(
  app: ElectronApplication,
  width: number,
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, to) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(to, 820);
  }, width);
}

export async function shots(
  app: ElectronApplication,
  page: Page,
  name: string,
): Promise<void> {
  const shot = async (look: string): Promise<void> => {
    await page.evaluate(async () => {
      const moving = (): Animation[] =>
        document
          .getAnimations()
          .filter(
            ({ effect }) => effect?.getComputedTiming().endTime !== Infinity,
          );
      for (let still = 0; still < 5; still += 1) {
        await new Promise((painted) => requestAnimationFrame(painted));
        const left = moving();
        if (left.length > 0) {
          still = 0;
          await Promise.allSettled(left.map(({ finished }) => finished));
        }
      }
    });
    await page.screenshot({
      path: test.info().outputPath("shots", `${name}-${look}.png`),
    });
  };
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await shot(scheme);
  }
  await resize(app, 800);
  await shot("narrow");
  await resize(app, 1280);
}
