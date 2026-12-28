import type { QuoteAnchor } from "@repo/passage/quote-anchor";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEngineClient } from "~/features/reader/lib/engine/engine-client";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type {
  EngineRequest,
  EngineResponse,
  EngineTransport,
} from "~/features/reader/lib/engine/engine-protocol";

const UNITS = [["The window is short."], ["Every token is counted."]];

const COUNTED: QuoteAnchor = {
  unit: "block",
  exact: "counted",
  prefix: null,
  suffix: null,
};

const WINDOW: QuoteAnchor = { ...COUNTED, exact: "window" };

type Bench = {
  sent: EngineRequest[];
  silent: { now: boolean };
  restart: () => void;
  open: () => EngineTransport;
};

function ask(fields: {
  corpus: string;
  units?: readonly (readonly string[])[];
}): EngineRequest {
  return { id: 1, kind: "anchor", units: null, anchors: [COUNTED], ...fields };
}

function find(fields: {
  corpus: string;
  parts?: readonly string[];
}): EngineRequest {
  return { id: 2, kind: "find", parts: null, query: "token", ...fields };
}

function ignore(): void {}

function bench(): Bench {
  const sent: EngineRequest[] = [];
  const silent = { now: false };
  let handle = createEngineHandler();
  let listener: (response: EngineResponse) => void = ignore;
  return {
    sent,
    silent,
    restart: () => {
      handle = createEngineHandler();
    },
    open: () => ({
      send: (request) => {
        sent.push(request);
        if (silent.now) return;
        void handle(request).then((reply) => {
          listener(reply.response);
        });
      },
      onResponse: (next) => {
        listener = next;
      },
      onFailure: () => null,
      close: () => {
        handle = createEngineHandler();
      },
    }),
  };
}

function unitsSent(engine: Bench) {
  return engine.sent.map((request) =>
    request.kind === "anchor" ? request.units : request.kind,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the engine's anchor", () => {
  it("places the anchors and keeps the units for the next request", async () => {
    const handle = createEngineHandler();

    expect((await handle(ask({ corpus: "a", units: UNITS }))).response).toEqual(
      {
        id: 1,
        kind: "anchored",
        placed: [{ block: 1, unit: 0, start: 15, end: 22 }],
      },
    );
    expect((await handle(ask({ corpus: "a" }))).response.kind).toBe("anchored");
  });

  it("answers failed for units it does not hold", async () => {
    const handle = createEngineHandler();

    expect((await handle(ask({ corpus: "unknown" }))).response).toEqual({
      id: 1,
      kind: "failed",
    });
  });

  it("forgets the oldest units past its limit, and not the find corpora", async () => {
    const handle = createEngineHandler();
    await handle(find({ corpus: "a", parts: ["a token"] }));
    for (const corpus of ["a", "b", "c", "d", "e"]) {
      await handle(ask({ corpus, units: UNITS }));
    }

    expect((await handle(ask({ corpus: "a" }))).response.kind).toBe("failed");
    expect((await handle(ask({ corpus: "e" }))).response.kind).toBe("anchored");
    expect((await handle(find({ corpus: "a" }))).response.kind).toBe("found");
  });
});

describe("EngineClient.anchors", () => {
  it("sends the units once per corpus, then only the anchors", async () => {
    const engine = bench();
    const client = createEngineClient(engine.open);
    const search = { corpus: "a", units: () => UNITS, anchors: [COUNTED] };

    expect(await client.anchors(search)).toEqual([
      { block: 1, unit: 0, start: 15, end: 22 },
    ]);
    expect(await client.anchors({ ...search, anchors: [WINDOW] })).toEqual([
      { block: 0, unit: 0, start: 4, end: 10 },
    ]);
    expect(unitsSent(engine)).toEqual([UNITS, null]);
  });

  it("sends the units again when the worker lost them", async () => {
    const engine = bench();
    const client = createEngineClient(engine.open);
    const search = { corpus: "a", units: () => UNITS, anchors: [COUNTED] };
    await client.anchors(search);
    engine.restart();

    expect(await client.anchors(search)).toHaveLength(1);
    expect(unitsSent(engine)).toEqual([UNITS, null, UNITS]);
  });

  it("lets the last anchor request win without dropping a find", async () => {
    const engine = bench();
    const client = createEngineClient(engine.open);
    const finding = client.find({
      corpus: "f",
      parts: () => ["a token"],
      query: "token",
    });
    const first = client.anchors({
      corpus: "a",
      units: () => UNITS,
      anchors: [COUNTED],
    });
    const last = client.anchors({
      corpus: "a",
      units: () => UNITS,
      anchors: [WINDOW],
    });

    expect(await first).toBeNull();
    expect(await last).toEqual([{ block: 0, unit: 0, start: 4, end: 10 }]);
    expect((await finding)?.total).toBe(1);
  });

  it("starts over with the units after the engine gave up", async () => {
    vi.useFakeTimers();
    const engine = bench();
    const client = createEngineClient(engine.open);
    const search = { corpus: "a", units: () => UNITS, anchors: [COUNTED] };
    engine.silent.now = true;
    const stuck = client.anchors(search);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await stuck).toBeNull();
    engine.silent.now = false;

    expect(await client.anchors(search)).toHaveLength(1);
    expect(unitsSent(engine)).toEqual([UNITS, UNITS]);
  });
});
