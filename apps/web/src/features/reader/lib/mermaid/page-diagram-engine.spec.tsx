import { afterEach, beforeEach, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => ({ count: 0, hostWidth: "", initialized: 0 }));

vi.mock("mermaid", () => {
  loaded.count += 1;
  return {
    default: {
      initialize: () => {
        loaded.initialized += 1;
      },
      parse: () => Promise.resolve({ diagramType: "flowchart-v2" }),
      render: (id: string, ...[, container]: [string, HTMLElement]) => {
        loaded.hostWidth = container.style.width;
        return Promise.resolve({
          svg: `<svg id="${id}" viewBox="0 0 40 20"><text>A</text></svg>`,
        });
      },
    },
  };
});

async function freshEngine() {
  vi.resetModules();
  return import("~/features/reader/lib/mermaid/page-diagram-engine");
}

beforeEach(() => {
  loaded.count = 0;
  loaded.initialized = 0;
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
});

afterEach(() => {
  Reflect.deleteProperty(document, "fonts");
  document.body.replaceChildren();
  document.documentElement.classList.remove("dark");
});

it("imports nothing before the first diagram", async () => {
  const { diagramEngine } = await freshEngine();

  diagramEngine().known({ source: "flowchart LR", scheme: "light" });

  expect(loaded.count).toBe(0);
});

it("keeps one engine for the whole page", async () => {
  const { diagramEngine } = await freshEngine();

  expect(diagramEngine()).toBe(diagramEngine());
});

it("draws in a hidden host as wide as the reading column", async () => {
  const { diagramEngine } = await freshEngine();

  const result = await diagramEngine().draw(
    { source: "flowchart LR\n  A", scheme: "light" },
    new AbortController().signal,
  );

  expect(result).toMatchObject({ status: "drawn", width: 40, height: 20 });
  expect(loaded.count).toBe(1);
  expect(loaded.hostWidth).toBe("680px");
  const host = document.querySelector<HTMLElement>("[data-diagram-host]");
  expect(host?.style.visibility).toBe("hidden");
  expect(host?.style.display).toBe("");
  expect(host?.childElementCount).toBe(0);
});

it("draws nothing in a theme the page no longer shows", async () => {
  const { diagramEngine } = await freshEngine();
  const request = { source: "flowchart LR\n  A", scheme: "dark" } as const;

  expect(
    await diagramEngine().draw(request, new AbortController().signal),
  ).toBeNull();
  expect(loaded.initialized).toBe(0);
  expect(diagramEngine().known(request)).toBeNull();

  document.documentElement.classList.add("dark");
  expect(
    await diagramEngine().draw(request, new AbortController().signal),
  ).toMatchObject({ status: "drawn" });
  expect(loaded.initialized).toBe(1);
});
