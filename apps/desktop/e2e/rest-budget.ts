import { setTimeout as sleep } from "node:timers/promises";

import type { ElectronApplication, Page } from "@playwright/test";

import { firstWindowSeenBy } from "./first-document.js";

const REST_MS = 10_000;
const QUIET_MS = 1500;
const QUIET_TRIES = 10;
const CALLBACK_RUNS = "__callbackRuns";

type Rest = {
  callbacks: number;
  animations: number;
  glyphAnimations: number;
};

export function countCallbacks(): void {
  const runs = { count: 0 };
  Reflect.set(window, "__callbackRuns", runs);
  const counted = (handler: unknown): unknown =>
    typeof handler === "function"
      ? (...args: unknown[]): unknown => {
          runs.count += 1;
          return Reflect.apply(handler, window, args);
        }
      : handler;
  for (const name of [
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
  ] as const) {
    const original = window[name] as (...args: unknown[]) => unknown;
    Reflect.set(window, name, (handler: unknown, ...timing: unknown[]) =>
      Reflect.apply(original, window, [counted(handler), ...timing]),
    );
  }
}

export async function windowCountingCallbacks(
  app: ElectronApplication,
): Promise<Page> {
  return firstWindowSeenBy(app, {
    mark: CALLBACK_RUNS,
    install: (opened) => opened.addInitScript(countCallbacks),
  });
}

async function restartCount(page: Page): Promise<void> {
  await page.evaluate((name) => {
    (Reflect.get(window, name) as { count: number }).count = 0;
  }, CALLBACK_RUNS);
}

async function callbackRuns(page: Page): Promise<number> {
  return page.evaluate(
    (name) => (Reflect.get(window, name) as { count: number }).count,
    CALLBACK_RUNS,
  );
}

async function quiet(page: Page): Promise<void> {
  for (let tries = 0; tries < QUIET_TRIES; tries += 1) {
    await restartCount(page);
    await sleep(QUIET_MS);
    if ((await callbackRuns(page)) === 0) return;
  }
}

export async function rest(page: Page): Promise<Rest> {
  await quiet(page);
  await restartCount(page);
  await sleep(REST_MS);
  const callbacks = await callbackRuns(page);
  return page.evaluate((runs) => {
    const animations = document.getAnimations();
    return {
      callbacks: runs,
      animations: animations.length,
      glyphAnimations: animations.filter((animation) => {
        const target =
          animation.effect instanceof KeyframeEffect
            ? animation.effect.target
            : null;
        return target?.closest(".glyph-wave") !== null && target !== null;
      }).length,
    };
  }, callbacks);
}
