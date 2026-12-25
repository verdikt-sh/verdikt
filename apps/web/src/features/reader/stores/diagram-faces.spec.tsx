import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { ColouredPart } from "~/features/reader/lib/engine/engine-protocol";
import type * as FacesStore from "~/features/reader/stores/diagram-faces";

let store: typeof FacesStore;

beforeEach(async () => {
  vi.resetModules();
  store = await import("~/features/reader/stores/diagram-faces");
});

function part(index: number, fingerprint = "plan.md@1"): ColouredPart {
  return { fingerprint, target: { kind: "block", index } };
}

function faceOf(of: ColouredPart) {
  return renderHook(({ shown }) => store.useDiagramFace(shown), {
    initialProps: { shown: of },
  });
}

it("shows every diagram drawn until told otherwise", () => {
  expect(faceOf(part(3)).result.current[0]).toBe("drawn");
});

it("turns one diagram to its source, and only that one", () => {
  const { result: third } = faceOf(part(3));
  const { result: fourth } = faceOf(part(4));
  const { result: rewritten } = faceOf(part(3, "plan.md@2"));

  act(() => {
    third.current[1]("source");
  });

  expect(third.current[0]).toBe("source");
  expect(fourth.current[0]).toBe("drawn");
  expect(rewritten.current[0]).toBe("drawn");
});

it("turns a diagram back to its drawing", () => {
  const { result: third } = faceOf(part(3));
  act(() => {
    third.current[1]("source");
  });

  act(() => {
    third.current[1]("drawn");
  });

  expect(third.current[0]).toBe("drawn");
});

it("shares the face of a diagram between all who show it", () => {
  const { result: block } = faceOf(part(3));
  const { result: overlay } = faceOf(part(3));

  act(() => {
    overlay.current[1]("source");
  });

  expect(block.current[0]).toBe("source");
});

it("remembers the source of 256 diagrams at most, forgetting the oldest", () => {
  const { result, rerender } = faceOf(part(0));
  for (let index = 0; index < 257; index += 1) {
    rerender({ shown: part(index) });
    act(() => {
      result.current[1]("source");
    });
  }

  expect(faceOf(part(0)).result.current[0]).toBe("drawn");
  expect(faceOf(part(1)).result.current[0]).toBe("source");
  expect(faceOf(part(256)).result.current[0]).toBe("source");
});

it("draws nothing again when a diagram is shown on the face it already has", () => {
  let renders = 0;
  const { result } = renderHook(() => {
    renders += 1;
    return store.useDiagramFace(part(3));
  });

  act(() => {
    result.current[1]("drawn");
  });

  expect(renders).toBe(1);
});
