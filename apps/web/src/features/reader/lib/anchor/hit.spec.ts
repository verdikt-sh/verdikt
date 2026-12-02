import { afterEach, expect, it, vi } from "vitest";

import { threadsAt } from "~/features/reader/lib/anchor/hit";

const POINT = { x: 10, y: 20 };

afterEach(() => {
  vi.unstubAllGlobals();
});

function rangeOver(text: string): Range {
  const range = document.createRange();
  range.selectNodeContents(document.createTextNode(text));
  return range;
}

it("gives each thread that owns a range under the point, once", () => {
  const stranger = rangeOver("a search match");
  const quote = rangeOver("the plan");
  const wider = rangeOver("the plan holds");
  const again = rangeOver("plan");
  const fromPoint = vi.fn(() => [
    { ranges: [stranger, quote] },
    { ranges: [wider, again] },
  ]);
  vi.stubGlobal("CSS", { highlights: { highlightsFromPoint: fromPoint } });

  const owners = new Map([
    [quote, "t1"],
    [wider, "t2"],
    [again, "t1"],
  ]);
  expect(threadsAt({ point: POINT, owners })).toEqual(["t1", "t2"]);
  expect(fromPoint).toHaveBeenCalledWith(10, 20);
});

it("gives no threads when no owned range is under the point", () => {
  const quote = rangeOver("the plan");
  vi.stubGlobal("CSS", {
    highlights: { highlightsFromPoint: () => [{ ranges: [rangeOver("x")] }] },
  });

  expect(threadsAt({ point: POINT, owners: new Map([[quote, "t1"]]) })).toEqual(
    [],
  );
});

it("gives no threads where the page cannot tell highlights at a point", () => {
  const quote = rangeOver("the plan");
  const owners = new Map([[quote, "t1"]]);

  vi.stubGlobal("CSS", { highlights: new Map() });
  expect(threadsAt({ point: POINT, owners })).toEqual([]);

  vi.stubGlobal("CSS", {});
  expect(threadsAt({ point: POINT, owners })).toEqual([]);
});
