import type { ElectronApplication, Page } from "@playwright/test";

import { firstWindowSeenBy } from "./first-document.js";

export type WorkerMessages = Record<string, number>;

const RECORD = "__verdiktWorkerMessages";

function countWorkerMessages(record: string): void {
  const counts: Record<string, number> = {};
  Reflect.set(window, record, counts);
  const send = Reflect.get(Worker.prototype, "postMessage") as (
    this: Worker,
    ...args: unknown[]
  ) => void;
  function postMessage(this: Worker, ...args: unknown[]): void {
    const message: unknown = args[0];
    const kind: unknown =
      typeof message === "object" && message !== null
        ? Reflect.get(message, "kind")
        : undefined;
    if (typeof kind === "string") {
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
    send.apply(this, args);
  }
  Object.defineProperty(Worker.prototype, "postMessage", {
    value: postMessage,
    configurable: true,
    writable: true,
  });
}

export async function watchWorkerMessages(
  app: ElectronApplication,
): Promise<Page> {
  return firstWindowSeenBy(app, {
    mark: RECORD,
    install: (opened) => opened.addInitScript(countWorkerMessages, RECORD),
  });
}

export function workerMessages(page: Page): Promise<WorkerMessages> {
  return page.evaluate(
    (record) => ({ ...(Reflect.get(window, record) as WorkerMessages) }),
    RECORD,
  );
}
