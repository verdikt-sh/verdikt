import type { ElectronApplication, Locator, Page } from "@playwright/test";

import { firstWindowSeenBy } from "./first-document.js";

export type Renders = { count: number; outside: string[] };

export function recordRenders(): void {
  const performedWork = 1;
  const componentTags = new Set([0, 1, 11, 14, 15]);
  const hostComponent = 5;
  type Fiber = {
    tag: number;
    flags: number;
    stateNode: unknown;
    memoizedProps: unknown;
    child: Fiber | null;
    sibling: Fiber | null;
    return: Fiber | null;
  };
  const seen = new WeakMap<object, Set<Fiber>>();
  const rendered: Fiber[] = [];
  const recording = { on: false, commits: 0 };

  const placeOfHostedTooltip = (fiber: Fiber): Element | null => {
    const props = Object(fiber.memoizedProps) as object;
    const registry: unknown = Reflect.get(props, "registry");
    const current: unknown = Reflect.get(Object(registry) as object, "current");
    const added: unknown =
      typeof current === "function"
        ? (current.call(registry) as unknown[]).at(-1)
        : undefined;
    const entry: unknown = Reflect.get(props, "entry") ?? added;
    const view: unknown = Reflect.get(Object(entry) as object, "currentView");
    if (typeof view !== "function") return null;
    const { trigger } = view.call(entry) as { trigger: unknown };
    return trigger instanceof Element ? trigger : null;
  };

  const elementOf = (fiber: Fiber): Element | null => {
    const below: Fiber[] = fiber.child === null ? [] : [fiber.child];
    while (below.length > 0) {
      const next = below.shift();
      if (next === undefined) break;
      if (next.tag === hostComponent && next.stateNode instanceof Element) {
        return next.stateNode;
      }
      if (next.sibling !== null) below.unshift(next.sibling);
      if (next.child !== null) below.unshift(next.child);
    }
    let above: Fiber | null = fiber;
    while (above !== null) {
      const trigger = placeOfHostedTooltip(above);
      if (trigger !== null) return trigger;
      if (above.tag === hostComponent && above.stateNode instanceof Element) {
        return above.stateNode;
      }
      above = above.return;
    }
    return null;
  };

  const onCommit = (root: { current: Fiber }): void => {
    recording.commits += 1;
    const before = seen.get(root) ?? new Set<Fiber>();
    const now = new Set<Fiber>();
    const stack: Fiber[] = [root.current];
    while (stack.length > 0) {
      const fiber = stack.pop();
      if (fiber === undefined) break;
      now.add(fiber);
      if (
        recording.on &&
        componentTags.has(fiber.tag) &&
        (fiber.flags & performedWork) === performedWork &&
        !before.has(fiber)
      ) {
        rendered.push(fiber);
      }
      if (fiber.sibling !== null) stack.push(fiber.sibling);
      if (fiber.child !== null) stack.push(fiber.child);
    }
    seen.set(root, now);
  };

  Reflect.set(window, "__renders", {
    commits: () => recording.commits,
    start: () => {
      rendered.length = 0;
      recording.on = true;
    },
    stop: (inside: readonly Element[]): Renders => {
      recording.on = false;
      return {
        count: rendered.length,
        outside: rendered
          .map(elementOf)
          .filter(
            (element) =>
              element === null ||
              !inside.some((place) => place.contains(element)),
          )
          .map((element) => element?.outerHTML.slice(0, 80) ?? "the root"),
      };
    },
  });
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => undefined,
    onScheduleFiberRoot: () => undefined,
    onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
      onCommit(root);
    },
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
  });
}

export async function windowRecordingRenders(
  app: ElectronApplication,
): Promise<Page> {
  return firstWindowSeenBy(app, {
    mark: "__renders",
    install: (opened) => opened.addInitScript(recordRenders),
  });
}

export async function startRecordingRenders(page: Page): Promise<void> {
  await page.evaluate(() => {
    (Reflect.get(window, "__renders") as { start: () => void }).start();
  });
}

export async function stopRecordingRenders(
  page: Page,
  inside: readonly Locator[],
): Promise<Renders> {
  const places = await Promise.all(
    inside.map((place) => place.elementHandle()),
  );
  return page.evaluate(
    (elements) =>
      (
        Reflect.get(window, "__renders") as {
          stop: (inside: readonly Element[]) => Renders;
        }
      ).stop(elements.filter((element) => element !== null)),
    places,
  );
}
