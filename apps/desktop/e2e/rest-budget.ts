import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { firstWindowSeenBy } from "./first-document.js";

const REST_MS = 10_000;
const QUIET_MS = 1500;
const QUIET_TRIES = 10;
const CALLBACK_RUNS = "__callbackRuns";
const WORKTREE_CHECK_MS = 2000;
const MOST_WORKTREE_CHECKS = Math.floor(REST_MS / WORKTREE_CHECK_MS) + 1;

type Run = { name: string; delay: unknown; at: number; setBy: string };

type Runs = { count: number; worktreeChecks: number; ran: Run[] };

type Rest = {
  callbacks: number;
  animations: number;
  glyphAnimations: number;
};

export function countCallbacks(): void {
  const worktreeCheckMs = 2000;
  const runs: Runs = { count: 0, worktreeChecks: 0, ran: [] };
  Reflect.set(window, "__callbackRuns", runs);
  const counted = (
    handler: unknown,
    kind: "count" | "worktreeChecks",
    from: Omit<Run, "at">,
  ): unknown =>
    typeof handler === "function"
      ? (...args: unknown[]): unknown => {
          runs[kind] += 1;
          if (kind === "count") {
            runs.ran.push({ ...from, at: Math.round(performance.now()) });
          }
          return Reflect.apply(handler, window, args);
        }
      : handler;
  for (const name of [
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
  ] as const) {
    const original = window[name] as (...args: unknown[]) => unknown;
    Reflect.set(window, name, (handler: unknown, ...timing: unknown[]) => {
      const kind =
        name === "setInterval" && timing[0] === worktreeCheckMs
          ? "worktreeChecks"
          : "count";
      return Reflect.apply(original, window, [
        counted(handler, kind, {
          name,
          delay: timing[0],
          setBy: new Error("set").stack ?? "",
        }),
        ...timing,
      ]);
    });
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
    Object.assign(Reflect.get(window, name) as object, {
      count: 0,
      worktreeChecks: 0,
      ran: [],
    });
  }, CALLBACK_RUNS);
}

async function callbackRuns(page: Page): Promise<Runs> {
  return page.evaluate(
    (name) => ({ ...(Reflect.get(window, name) as Runs) }),
    CALLBACK_RUNS,
  );
}

async function quiet(page: Page): Promise<void> {
  for (let tries = 0; tries < QUIET_TRIES; tries += 1) {
    await restartCount(page);
    await sleep(QUIET_MS);
    if ((await callbackRuns(page)).count === 0) return;
  }
}

export async function rest(page: Page): Promise<Rest> {
  await quiet(page);
  await restartCount(page);
  await sleep(REST_MS);
  const { count, worktreeChecks, ran } = await callbackRuns(page);
  if (count > 0) {
    const path = test.info().outputPath("callbacks-at-rest.json");
    writeFileSync(path, JSON.stringify(ran, null, 2));
    await test.info().attach("callbacks-at-rest.json", { path });
  }
  expect(worktreeChecks).toBeLessThanOrEqual(MOST_WORKTREE_CHECKS);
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
  }, count);
}
