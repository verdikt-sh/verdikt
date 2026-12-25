import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ManualResizeObserver, resizeObserved } from "~/__tests__/jsdom-stubs";
import { useViewPosition } from "~/features/task-view/hooks/use-view-position";
import { keptViewPosition, rememberViewPosition } from "~/lib/task-panels";
import { flushTaskPanels } from "~/lib/task-panels-storage";

const ONE = "0190a4c0-0000-7000-8000-000000000101";
const TWO = "0190a4c0-0000-7000-8000-000000000102";

type Scroller = { element: HTMLElement; grow: (room: number) => void };
type Move = { by: "user" | "page"; top: number };

const VIEW_HEIGHT = 600;

function scrollerWithRoom(initialRoom: number): Scroller {
  let room = initialRoom;
  let top = 0;
  const element = document.createElement("main");
  element.append(document.createElement("div"));
  Object.defineProperty(element, "scrollTop", {
    get: () => top,
    set: (wanted: number) => {
      top = Math.max(0, Math.min(wanted, room));
    },
  });
  element.scrollTo = ((options: ScrollToOptions) => {
    element.scrollTop = options.top ?? top;
  }) as HTMLElement["scrollTo"];
  Object.defineProperty(element, "clientHeight", { get: () => VIEW_HEIGHT });
  Object.defineProperty(element, "scrollHeight", {
    get: () => room + VIEW_HEIGHT,
  });
  return {
    element,
    grow: (next) => {
      room = next;
      if (top > room) {
        top = room;
        element.dispatchEvent(new Event("scroll"));
      }
      resizeObserved();
    },
  };
}

function scrollBy(element: HTMLElement, { by, top }: Move): void {
  if (by === "user") element.dispatchEvent(new Event("wheel"));
  element.scrollTop = top;
  element.dispatchEvent(new Event("scroll"));
}

function userScrolls(element: HTMLElement, top: number): void {
  scrollBy(element, { by: "user", top });
  element.dispatchEvent(new Event("scrollend"));
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", ManualResizeObserver);
  rememberViewPosition(ONE, 0);
  rememberViewPosition(TWO, 0);
});

afterEach(() => {
  flushTaskPanels();
  vi.unstubAllGlobals();
});

describe("the view position", () => {
  it("comes back where the task view was left, before the first frame", () => {
    rememberViewPosition(ONE, 640);
    const { element } = scrollerWithRoom(2000);

    renderHook(() => {
      useViewPosition(ONE, element);
    });

    expect(element.scrollTop).toBe(640);
  });

  it("is remembered once the user stops scrolling, and when the task view is left", () => {
    const { element } = scrollerWithRoom(2000);
    const view = renderHook(() => {
      useViewPosition(ONE, element);
    });

    userScrolls(element, 300);
    expect(keptViewPosition(ONE)).toBe(300);

    scrollBy(element, { by: "user", top: 420 });
    view.unmount();

    expect(keptViewPosition(ONE)).toBe(420);
  });

  it("moves to the place of the next task, or to its top, when the same view shows another task", () => {
    rememberViewPosition(TWO, 120);
    const { element } = scrollerWithRoom(2000);
    const view = renderHook(
      ({ taskId }) => {
        useViewPosition(taskId, element);
      },
      { initialProps: { taskId: ONE } },
    );
    userScrolls(element, 500);

    view.rerender({ taskId: TWO });
    expect(element.scrollTop).toBe(120);
    expect(keptViewPosition(ONE)).toBe(500);

    rememberViewPosition(ONE, 0);
    view.rerender({ taskId: ONE });
    expect(element.scrollTop).toBe(0);
  });

  it("reaches its place once the content below has grown tall enough", () => {
    rememberViewPosition(ONE, 640);
    const { element, grow } = scrollerWithRoom(100);

    renderHook(() => {
      useViewPosition(ONE, element);
    });
    expect(element.scrollTop).toBe(100);

    grow(2000);
    expect(element.scrollTop).toBe(640);
  });

  it("leaves the view where the user took it while the content was still growing", () => {
    rememberViewPosition(ONE, 640);
    const { element, grow } = scrollerWithRoom(100);
    renderHook(() => {
      useViewPosition(ONE, element);
    });

    userScrolls(element, 40);
    grow(2000);

    expect(element.scrollTop).toBe(40);
    expect(keptViewPosition(ONE)).toBe(40);
  });

  it("keeps its place when the content shrinks for a moment and grows back", () => {
    rememberViewPosition(ONE, 640);
    const { element, grow } = scrollerWithRoom(2000);
    const view = renderHook(() => {
      useViewPosition(ONE, element);
    });

    grow(0);
    expect(element.scrollTop).toBe(0);
    grow(2000);
    expect(element.scrollTop).toBe(640);

    grow(0);
    view.unmount();
    expect(keptViewPosition(ONE)).toBe(640);
  });

  it("puts the view back when the page moves it before the user scrolls", () => {
    rememberViewPosition(ONE, 640);
    const { element } = scrollerWithRoom(2000);
    renderHook(() => {
      useViewPosition(ONE, element);
    });

    scrollBy(element, { by: "page", top: 0 });

    expect(element.scrollTop).toBe(640);
  });

  it("follows the page's own scrolls once the user has scrolled", () => {
    const { element } = scrollerWithRoom(2000);
    const view = renderHook(() => {
      useViewPosition(ONE, element);
    });
    userScrolls(element, 300);

    scrollBy(element, { by: "page", top: 900 });
    view.unmount();

    expect(keptViewPosition(ONE)).toBe(900);
  });
});
