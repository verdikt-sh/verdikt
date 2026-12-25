import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type * as Hook from "~/features/terminal/hooks/use-xterm";
import type { HoveredLink } from "~/features/terminal/lib/xterm-links";
import type { OpenPath, PathTarget } from "~/hooks/use-open-path";

const NO_PATHS: OpenPath = {
  root: null,
  actionOf: () => undefined,
  open: () => undefined,
};

const focus = vi.hoisted(() => vi.fn<() => void>());
const drawings = vi.hoisted(() => new Set<() => void>());
const themes = vi.hoisted(() => [] as (() => unknown)[]);
const platforms = vi.hoisted(() => [] as unknown[]);
const hovers = vi.hoisted(
  () => [] as ((link: HoveredLink | undefined) => void)[],
);
const shiftEntersOf = vi.hoisted(() => [] as (() => string | null)[]);
const pathLinksOf = vi.hoisted(
  () => [] as (() => Pick<OpenPath, "root" | "open"> | null)[],
);

vi.mock("~/lib/host", () => ({
  hostPlatform: "darwin",
}));

vi.mock("~/features/terminal/lib/xterm-theme", () => ({
  xtermTheme: (_tokens: unknown, { surface }: { surface: string }) => ({
    background: surface,
  }),
}));

vi.mock("~/features/terminal/lib/xterm-factory", () => ({
  createXterm: (
    _container: unknown,
    options: {
      theme?: () => unknown;
      platform: unknown;
      onLinkHover: (link: HoveredLink | undefined) => void;
      pathLinks: () => Pick<OpenPath, "root" | "open"> | null;
      shiftEnter: () => string | null;
    },
  ) => {
    pathLinksOf.push(options.pathLinks);
    shiftEntersOf.push(options.shiftEnter);
    if (options.theme !== undefined) themes.push(options.theme);
    hovers.push(options.onLinkHover);
    platforms.push(options.platform);
    return {
      write: () => undefined,
      writeSnapshot: () => undefined,
      focus,
      stopFind: () => undefined,
      dispose: () => undefined,
      park: () => undefined,
      shelve: () => undefined,
      whenDrawn: (listener: () => void) => {
        drawings.add(listener);
        return () => drawings.delete(listener);
      },
    };
  },
}));

let useXterm: typeof Hook.useXterm;

beforeEach(async () => {
  vi.resetModules();
  focus.mockReset();
  drawings.clear();
  themes.length = 0;
  platforms.length = 0;
  hovers.length = 0;
  pathLinksOf.length = 0;
  shiftEntersOf.length = 0;
  ({ useXterm } = await import("~/features/terminal/hooks/use-xterm"));
});

afterEach(() => {
  document.body.replaceChildren();
});

function handle(): TerminalHandle {
  return {
    terminalId: "t1",
    input: () => undefined,
    acknowledge: () => undefined,
    setVisible: () => undefined,
    resize: async () => undefined,
    onOutput: () => () => undefined,
    onSnapshot: () => () => undefined,
    onExit: () => () => undefined,
    onLost: () => () => undefined,
    close: async () => undefined,
  };
}

function attach(
  place: { keep: string | null; surface: "code" | "page" } = {
    keep: null,
    surface: "code",
  },
): () => void {
  const container = document.createElement("div");
  document.body.append(container);
  const shown = handle();
  return renderHook(() =>
    useXterm(shown, { container, paths: NO_PATHS, ...place }),
  ).unmount;
}

it("says when the terminal has drawn, for as long as it is shown", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const shown = handle();
  const onDrawn = vi.fn();
  const { unmount } = renderHook(() =>
    useXterm(shown, {
      container,
      paths: NO_PATHS,
      keep: null,
      surface: "page",
      onDrawn,
    }),
  );

  for (const listener of drawings) listener();
  expect(onDrawn).toHaveBeenCalledOnce();

  unmount();
  expect(drawings.size).toBe(0);
});

it("takes the focus when the terminal opens", () => {
  attach();

  expect(focus).toHaveBeenCalledOnce();
});

it("takes the focus again when the place it is kept for is asked to, for as long as it is shown", async () => {
  const { focusTerminalOf } = await import("~/lib/terminal-focus");
  const leave = attach({ keep: "session-1", surface: "page" });
  focus.mockClear();

  expect(focusTerminalOf("session-2")).toBe(false);
  expect(focus).not.toHaveBeenCalled();
  expect(focusTerminalOf("session-1")).toBe(true);
  expect(focus).toHaveBeenCalledOnce();

  leave();
  expect(focusTerminalOf("session-1")).toBe(false);
});

it("leaves the focus where the user went since they asked for the terminal, until they ask for one again", async () => {
  const { askTerminalOf, noteUserAt } = await import("~/lib/terminal-focus");

  askTerminalOf("session-1");
  noteUserAt("elsewhere");
  attach({ keep: "session-1", surface: "page" });
  expect(focus).not.toHaveBeenCalled();

  askTerminalOf("session-2");
  attach({ keep: "session-2", surface: "page" });
  expect(focus).toHaveBeenCalledOnce();
});

it("leaves the focus in a field the user types in elsewhere, such as a session being renamed", () => {
  const field = document.createElement("input");
  document.body.append(field);
  field.focus();

  attach();

  expect(focus).not.toHaveBeenCalled();
  expect(field).toHaveFocus();
});

it.each([
  { keep: null, surface: "code" },
  { keep: null, surface: "page" },
  { keep: "session-1", surface: "page" },
] as const)(
  "paints a terminal kept as $keep on the $surface surface it sits on",
  (place) => {
    attach(place);

    expect(themes.map((theme) => theme())).toEqual([
      { background: place.surface },
    ]);
  },
);

it.each([
  { keep: null, surface: "code" },
  { keep: "session-1", surface: "page" },
] as const)(
  "tells a terminal kept as $keep which platform the host runs on",
  (place) => {
    attach(place);

    expect(platforms).toEqual(["darwin"]);
  },
);

const HOVERED: HoveredLink = {
  kind: "web",
  scheme: "https://",
  host: "example.com",
  rest: "/docs",
  lookalike: false,
  opensWith: "⌘",
  place: { left: 16, top: 34, height: 17 },
};

it("shows the link the terminal hovers until it is left, and none once that terminal goes", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const { result, rerender } = renderHook(
    ({ shown }) =>
      useXterm(shown, {
        container,
        keep: null,
        surface: "code",
        paths: NO_PATHS,
      }),
    { initialProps: { shown: handle() } },
  );
  const [hover] = hovers;

  act(() => {
    hover?.(HOVERED);
  });
  expect(result.current.hoveredLink).toEqual(HOVERED);
  act(() => {
    hover?.(undefined);
  });
  expect(result.current.hoveredLink).toBeUndefined();
  act(() => {
    hover?.(HOVERED);
  });
  rerender({ shown: handle() });
  expect(result.current.hoveredLink).toBeUndefined();
});

it("gives the terminal the paths of its latest render, without making it again", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const shown = handle();
  const first = vi.fn<(target: PathTarget) => void>();
  const second = vi.fn<(target: PathTarget) => void>();
  const { rerender } = renderHook(
    ({ paths }) =>
      useXterm(shown, { container, keep: null, surface: "code", paths }),
    { initialProps: { paths: { ...NO_PATHS, open: first } } },
  );
  const [pathLinks] = pathLinksOf;
  expect(pathLinks?.()?.root).toBeNull();

  rerender({ paths: { ...NO_PATHS, root: "/w/fix-login", open: second } });
  pathLinks?.()?.open({ path: "src/a.ts", line: null, column: null });

  expect(pathLinksOf).toHaveLength(1);
  expect(pathLinks?.()?.root).toBe("/w/fix-login");
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledExactlyOnceWith({
    path: "src/a.ts",
    line: null,
    column: null,
  });
});

it.each([
  {
    name: "the sequence it is given",
    shiftEnter: "\u001B\r",
    sent: "\u001B\r",
  },
  { name: "none when it is given none", shiftEnter: null, sent: null },
])("tells the xterm $name for ⇧↵", ({ shiftEnter, sent }) => {
  const container = document.createElement("div");
  document.body.append(container);
  renderHook(() =>
    useXterm(handle(), {
      container,
      keep: null,
      surface: "code",
      paths: NO_PATHS,
      shiftEnter,
    }),
  );

  expect(shiftEntersOf[0]?.()).toBe(sent);
});
