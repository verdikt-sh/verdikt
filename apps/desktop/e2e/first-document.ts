import type { ElectronApplication, Page } from "@playwright/test";

const MARK_POLL_MS = 50;

export type FirstDocumentWatcher = {
  mark: string;
  install: (page: Page) => Promise<unknown>;
};

export async function firstWindowSeenBy(
  app: ElectronApplication,
  { mark, install }: FirstDocumentWatcher,
): Promise<Page> {
  const page = await app.firstWindow();
  await install(page);
  const watching = await page.evaluate(
    (name) => Reflect.has(window, name),
    mark,
  );
  if (!watching) {
    await page.reload();
    await page.waitForFunction((name) => Reflect.has(window, name), mark, {
      polling: MARK_POLL_MS,
    });
  }
  return page;
}
