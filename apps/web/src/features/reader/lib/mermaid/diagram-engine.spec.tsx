import { afterEach, beforeEach, expect, it } from "vitest";

import {
  createDiagramEngine,
  type DiagramEngine,
  type MermaidModule,
} from "~/features/reader/lib/mermaid/diagram-engine";

type Call =
  | { kind: "initialize"; theme: unknown }
  | { kind: "parse"; text: string }
  | { kind: "render"; id: string; text: string; inHost: boolean };

const VALID = "flowchart LR\n  A --> B";

let host: HTMLElement;
let module: FakeMermaid;
let loads: number;
let failLoad: boolean;
let shown: string | null;
let loading: Promise<void>;

function drawingOf(id: string): string {
  return `<svg id="${id}" width="100%" style="max-width: 120px;" viewBox="0 0 120 80"><style>#${id} .node{fill:#fff}</style><text>${id}</text></svg>`;
}

class FakeMermaid implements MermaidModule {
  public readonly calls: Call[] = [];
  public broken = new Set<string>();
  public rendering = 0;
  public mostAtOnce = 0;
  public leaveBehind = false;
  public svgOf: (id: string) => string = drawingOf;
  private host: Element | null = null;

  public initialize(config: object): void {
    this.calls.push({
      kind: "initialize",
      theme: Reflect.get(config, "theme"),
    });
  }

  public async parse(text: string): Promise<unknown> {
    this.calls.push({ kind: "parse", text });
    await Promise.resolve();
    if (this.broken.has(text)) {
      throw Object.assign(new Error("Parse error on line 2"), {
        hash: { text: ">", token: "INVALID", loc: { first_line: 2 } },
      });
    }
    return { diagramType: "flowchart-v2" };
  }

  public async render(
    id: string,
    ...[text, container]: [string, Element]
  ): Promise<{ svg: string }> {
    this.host = container;
    this.calls.push({
      kind: "render",
      id,
      text,
      inHost: container.isConnected,
    });
    this.rendering += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.rendering);
    const scratch = document.createElement("div");
    scratch.id = `d${id}`;
    container.append(scratch);
    if (this.leaveBehind) document.body.append(scratch.cloneNode());
    await new Promise((resolve) => setTimeout(resolve, 5));
    this.rendering -= 1;
    return { svg: this.svgOf(id) };
  }

  public hostChildren(): number {
    return this.host?.childElementCount ?? -1;
  }
}

function engine(): DiagramEngine {
  return createDiagramEngine({
    version: "11.17.2",
    load: async () => {
      loads += 1;
      await loading;
      if (failLoad) throw new Error("chunk failed");
      return module;
    },
    config: (theme: string) =>
      shown === null || shown === theme ? ({ theme } as never) : null,
    host: () => host,
    settled: () => Promise.resolve(),
  });
}

function ask(source: string, theme: string = "light") {
  return { source, theme };
}

function live(): AbortSignal {
  return new AbortController().signal;
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  module = new FakeMermaid();
  loads = 0;
  failLoad = false;
  shown = null;
  loading = Promise.resolve();
});

function held(): () => void {
  const { promise, resolve } = Promise.withResolvers<void>();
  loading = promise;
  return resolve;
}

afterEach(() => {
  document.body.replaceChildren();
});

it("parses before it renders, in the attached host", async () => {
  const result = await engine().draw(ask(VALID), live());

  expect(module.calls).toEqual([
    { kind: "initialize", theme: "light" },
    { kind: "parse", text: VALID },
    { kind: "render", id: "vkd1b", text: VALID, inHost: true },
  ]);
  expect(result).toMatchObject({
    status: "drawn",
    id: "vkd1b",
    width: 120,
    height: 80,
  });
  const svg = result?.status === "drawn" ? result.svg : "";
  expect(svg).toContain('width="120"');
  expect(svg).toContain('height="80"');
  expect(svg).not.toContain("max-width");
  expect(svg).toContain("#vkd1b .node{fill:#fff}");
});

it("draws one diagram at a time, each with its own id", async () => {
  const diagrams = engine();
  const results = await Promise.all(
    ["flowchart LR\n  A", "flowchart LR\n  B", "flowchart LR\n  C"].map(
      (source) => diagrams.draw(ask(source), live()),
    ),
  );

  expect(module.mostAtOnce).toBe(1);
  expect(
    results.map((result) => result?.status === "drawn" && result.id),
  ).toEqual(["vkd1b", "vkd2b", "vkd3b"]);
});

it("initializes again only when the theme changes", async () => {
  const diagrams = engine();
  await diagrams.draw(ask("flowchart LR\n  A"), live());
  await diagrams.draw(ask("flowchart LR\n  B"), live());
  await diagrams.draw(ask("flowchart LR\n  B", "dark"), live());
  await diagrams.draw(ask("flowchart LR\n  C", "dark"), live());

  expect(module.calls.filter((call) => call.kind === "initialize")).toEqual([
    { kind: "initialize", theme: "light" },
    { kind: "initialize", theme: "dark" },
  ]);
});

it("gives the last drawing of a source, whatever its theme", async () => {
  const diagrams = engine();
  expect(diagrams.lastOf("flowchart LR\n  A")).toBeNull();
  await diagrams.draw(ask("flowchart LR\n  A", "paper"), live());
  const nord = await diagrams.draw(ask("flowchart LR\n  A", "nord"), live());
  await diagrams.draw(ask("flowchart LR\n  B", "dark"), live());

  expect(diagrams.lastOf("flowchart LR\n  A")).toBe(nord);
  expect(diagrams.lastOf("  A")).toBeNull();
});

it("answers a known diagram from memory, without calling mermaid", async () => {
  const diagrams = engine();
  expect(diagrams.known(ask(VALID))).toBeNull();
  const drawn = await diagrams.draw(ask(VALID), live());
  const calls = module.calls.length;

  expect(diagrams.known(ask(VALID))).toBe(drawn);
  expect(await diagrams.draw(ask(VALID), live())).toBe(drawn);
  expect(diagrams.known(ask(VALID, "dark"))).toBeNull();
  expect(module.calls).toHaveLength(calls);
});

it("forgets the oldest of more than 64 diagrams", async () => {
  const diagrams = engine();
  const sources = Array.from(
    { length: 65 },
    (_, index) => `graph LR\n  N${index}`,
  );
  for (const source of sources) await diagrams.draw(ask(source), live());

  expect(diagrams.known(ask(sources[0] ?? ""))).toBeNull();
  expect(diagrams.known(ask(sources[64] ?? ""))).not.toBeNull();
});

it("refuses a source that loads a URL before mermaid ever sees it", async () => {
  const source =
    'flowchart LR\n  A --> B\n  B@{ img: "https://example.com/a.png" }';

  expect(await engine().draw(ask(source), live())).toEqual({
    status: "failed",
    reason: "loads-url",
    line: 3,
    detail: null,
  });
  expect(module.calls).toEqual([]);
  expect(loads).toBe(0);
});

it("refuses a source too large to draw before mermaid ever sees it", async () => {
  const source = `flowchart LR\n${"  A --> B\n".repeat(5000)}`;

  expect(await engine().draw(ask(source), live())).toEqual({
    status: "failed",
    reason: "too-large",
    line: null,
    detail: null,
  });
  expect(module.calls).toEqual([]);
});

it("does not render a diagram mermaid cannot parse, and remembers where it fails", async () => {
  module.broken.add("flowchart LR\n  A -- > B");
  const diagrams = engine();

  const result = await diagrams.draw(ask("flowchart LR\n  A -- > B"), live());

  expect(result).toEqual({
    status: "failed",
    reason: "syntax",
    line: 2,
    detail: { kind: "unexpected", text: ">" },
  });
  expect(module.calls.map((call) => call.kind)).toEqual([
    "initialize",
    "parse",
  ]);
  expect(diagrams.known(ask("flowchart LR\n  A -- > B"))).toBe(result);
});

it("leaves the host empty and nothing of mermaid under the body", async () => {
  module.leaveBehind = true;
  await engine().draw(ask(VALID), live());

  expect(module.hostChildren()).toBe(0);
  expect(document.querySelector("#dvkd1b")).toBeNull();
});

it("leaves the host empty after a render that fails", async () => {
  module.svgOf = () => {
    throw new Error("getBBox is not a function");
  };

  const result = await engine().draw(ask(VALID), live());

  expect(result).toMatchObject({ status: "failed", reason: "syntax" });
  expect(module.hostChildren()).toBe(0);
});

it("refuses a drawing whose style sheet reaches outside", async () => {
  module.svgOf = (id) =>
    `<svg id="${id}" viewBox="0 0 10 10"><style>@import "https://example.com/a.css";</style></svg>`;

  expect(await engine().draw(ask(VALID), live())).toEqual({
    status: "failed",
    reason: "loads-url",
    line: null,
    detail: null,
  });
});

it("calls nothing for a request given up before its turn", async () => {
  const diagrams = engine();
  const giveUp = new AbortController();
  const first = diagrams.draw(ask("flowchart LR\n  A"), live());
  const second = diagrams.draw(ask("flowchart LR\n  B"), giveUp.signal);
  giveUp.abort();

  await first;
  expect(await second).toBeNull();
  expect(
    module.calls.flatMap((call) =>
      call.kind === "initialize" ? [] : [call.text],
    ),
  ).toEqual(["flowchart LR\n  A", "flowchart LR\n  A"]);
});

it("does not remember an engine that failed to load, and loads it again", async () => {
  failLoad = true;
  const diagrams = engine();

  expect(await diagrams.draw(ask(VALID), live())).toEqual({
    status: "failed",
    reason: "not-loaded",
    line: null,
    detail: null,
  });
  expect(diagrams.known(ask(VALID))).toBeNull();

  failLoad = false;
  expect(await diagrams.draw(ask(VALID), live())).toMatchObject({
    status: "drawn",
  });
  expect(loads).toBe(2);
});

it("loads mermaid once for every diagram", async () => {
  const diagrams = engine();
  await Promise.all([
    diagrams.draw(ask("flowchart LR\n  A"), live()),
    diagrams.draw(ask("flowchart LR\n  B"), live()),
  ]);

  expect(loads).toBe(1);
});

it("fails to draw under a configuration mermaid refused, and configures it again next time", async () => {
  const diagrams = engine();
  const initialize = module.initialize.bind(module);
  let refusals = 1;
  module.initialize = (config) => {
    if (refusals > 0) {
      refusals -= 1;
      throw new Error("khroma cannot read the colour");
    }
    initialize(config);
  };

  expect(await diagrams.draw(ask(VALID), live())).toEqual({
    status: "failed",
    reason: "syntax",
    line: null,
    detail: null,
  });
  expect(await diagrams.draw(ask("flowchart LR\n  B"), live())).toMatchObject({
    status: "drawn",
  });
  expect(module.calls.filter((call) => call.kind === "initialize")).toEqual([
    { kind: "initialize", theme: "light" },
  ]);
});

it("fails to draw a drawing it cannot read, without blaming a URL", async () => {
  module.svgOf = () => `<svg><text>no box</text></svg>`;

  expect(await engine().draw(ask(VALID), live())).toEqual({
    status: "failed",
    reason: "syntax",
    line: null,
    detail: null,
  });
});

it("gives up a request whose page turned to another theme while mermaid loaded", async () => {
  const diagrams = engine();
  const release = held();
  const light = diagrams.draw(ask(VALID), live());
  await Promise.resolve();
  shown = "dark";
  release();

  expect(await light).toBeNull();
  expect(module.calls).toEqual([]);
  expect(diagrams.known(ask(VALID))).toBeNull();

  expect(await diagrams.draw(ask(VALID, "dark"), live())).toMatchObject({
    status: "drawn",
  });
  expect(module.calls.filter((call) => call.kind === "initialize")).toEqual([
    { kind: "initialize", theme: "dark" },
  ]);
});

it("calls nothing for a request given up while mermaid loads", async () => {
  const diagrams = engine();
  const giveUp = new AbortController();
  const release = held();
  const request = diagrams.draw(ask(VALID), giveUp.signal);
  await Promise.resolve();
  giveUp.abort();
  release();

  expect(await request).toBeNull();
  expect(module.calls).toEqual([]);
  expect(diagrams.known(ask(VALID))).toBeNull();
});
