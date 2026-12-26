import { SHORTCUT_MESSAGE } from "@repo/sdk/electron-bridge";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useShortcut } from "~/hooks/use-shortcut";
import { chooseShortcut } from "~/lib/host";

function fire(shortcut: unknown): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: { type: SHORTCUT_MESSAGE, shortcut },
      }),
    );
  });
}

it("calls its handler for its own shortcut only, with the chord's index", () => {
  const handler = vi.fn();
  renderHook(() => {
    useShortcut("go-to-task", handler);
  });

  fire({ id: "toggle-sidebar", index: 0 });
  fire({ id: "go-to-task", index: 4 });

  expect(handler).toHaveBeenCalledExactlyOnceWith(4, false);
});

it("tells a shortcut chosen by its name from a pressed one", () => {
  const handler = vi.fn();
  const { unmount } = renderHook(() => {
    useShortcut("close-tab", handler);
  });

  chooseShortcut("close-tab");
  expect(handler).toHaveBeenCalledExactlyOnceWith(0, true);

  unmount();
  chooseShortcut("close-tab");
  expect(handler).toHaveBeenCalledOnce();
});

it("calls the handler of the latest render", () => {
  const first = vi.fn();
  const latest = vi.fn();
  const { rerender } = renderHook(
    ({ handler }) => {
      useShortcut("toggle-sidebar", handler);
    },
    { initialProps: { handler: first } },
  );

  rerender({ handler: latest });
  fire({ id: "toggle-sidebar", index: 0 });

  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
});

it("stops listening once unmounted", () => {
  const handler = vi.fn();
  const { unmount } = renderHook(() => {
    useShortcut("toggle-sidebar", handler);
  });

  unmount();
  fire({ id: "toggle-sidebar", index: 0 });

  expect(handler).not.toHaveBeenCalled();
});
