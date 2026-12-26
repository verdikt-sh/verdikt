import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarkdownReader } from "~/features/reader/components/markdown-reader";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type { LineRange } from "~/features/reader/lib/line-range";
import type {
  ReaderDocument,
  ReaderLinks,
} from "~/features/reader/lib/reader-document";

vi.mock("~/features/reader/lib/mermaid/page-diagram-engine", () => ({
  diagramEngine: () => ({
    known: () => null,
    lastOf: () => null,
    draw: () => Promise.resolve(null),
  }),
}));

type Opening = {
  lines?: LineRange | null;
  initialAnchor?: string | null;
  onAnchorChange?: (anchor: string | null) => void;
};

const PLAN = `---
type: plan
status: ready
date: 2026-11-13
branch: alex/rate-limiting-on-the-public
commit: 4f2a9c1e7b3d5a8c0e6f1b2d9a7c4e3f5b8d0a61
---

# Plan: rate limiting on the public API

> [!NOTE]
> Ready for review. Phase 1 is implemented behind \`RATE_LIMIT_ENABLED\`; nothing is on in production yet.

We limit every API token to **100 requests per minute**, counted in Redis, and we tell clients where they stand with the standard \`RateLimit\` headers. The limiter is one middleware in front of the public router. No handler changes, and the console's own API is left alone.

## A token over its limit gets a 429, and nobody else notices

- A token that goes over its limit gets a \`429\` with a \`Retry-After\`, within one request of crossing the line.
- Under the limit, the middleware adds less than 1 ms at p95.
- If Redis is down, the API keeps answering: we fail open and alert.
- Limits are per token, never per IP address, so a customer behind one NAT is not punished for its neighbours.

Out of scope: per-plan limits, limits on the console's own API, and anything that needs a new table. The research is in [research.md](research.md).

## The limiter sits between auth and the handlers

The limiter runs after authentication, because the key is the token, and before any handler, so a rejected request costs one Redis round trip and nothing else.

\`\`\`mermaid
flowchart LR
  A[Request] --> B[Auth]
  B --> C{Rate limiter}
  C -- under the limit --> D[Handler]
  C -- over the limit --> E[429 Too Many Requests]
  C <--> R[(Redis)]
\`\`\`

Unauthenticated requests never reach the limiter: \`auth()\` already answers \`401\` in \`src/api/public/middleware/auth.ts:18-34\`, and the existing WAF rule caps them by IP address. Every middleware is mounted in one place, \`src/api/public/router.ts:12-30\`, so that is the only existing file that learns about the limiter.

\`\`\`text
src/api/public/
├── router.ts                  mounts the limiter after auth()
└── middleware/
    ├── auth.ts                the token becomes required
    ├── rate-limit.ts          new: the window arithmetic
    └── rate-limit.spec.ts     new: unit tests on a fake clock
docs/
└── rate-limits.md             one new section for customers
\`\`\`

## A fixed window per token is enough for now

We use a fixed window per token: one counter per minute, reset on the minute. It is the simplest thing that works, a single \`INCR\` and an \`EXPIRE\`, and it is what the billing service already does for its own quotas in \`src/billing/quota.ts:8-14\`.

| Option | Redis keys per token | Burst at the boundary | Cost per request |
| --- | ---: | ---: | --- |
| **Fixed window** | 1 | up to 2× | 1 round trip |
| Sliding window counter | 2 | about 1.1× | 1 round trip, pipelined |
| Sliding log | 1 sorted set | none | grows with the limit |
| Token bucket | 1 hash, Lua | none | 1 round trip, script |

> [!IMPORTANT]
> Decision: a fixed window now. If shadow mode shows bursts at the boundary on the payment endpoints, we move to the sliding window counter; the key format already leaves room for it.

## Phase 1 counts and rejects, behind a flag

One pipeline per request. The key carries the minute, so there is nothing to reset and nothing to clean up. The flag \`RATE_LIMIT_ENABLED\` is off by default; \`bench/rate-limit.ts\` does not exist yet and comes with phase 2.

### \`src/api/public/middleware/rate-limit.ts\`

New file. \`hit()\` counts the request and says where the token stands.

\`\`\`diff
+import type { Redis } from "ioredis";
+
+const LIMIT = 100;
+
+export async function hit(redis: Redis, token: string, now = Date.now()) {
+  const window = Math.floor(now / 60_000);
+  const key = \`rl:\${token}:\${window}\`;
+
+  const [count] = await redis
+    .multi()
+    .incr(key)
+    .expire(key, 120) // two windows, so a late read still finds it
+    .exec();
+
+  return {
+    limit: LIMIT,
+    count: Number(count),
+    remaining: Math.max(0, LIMIT - Number(count)),
+    reset: (window + 1) * 60 - Math.floor(now / 1000),
+  };
+}
\`\`\`

### \`src/api/public/router.ts\`

The limiter is mounted right after \`auth()\`, which now refuses a request without a token.

\`\`\`diff
@@ -12,7 +12,8 @@ export function createPublicRouter(deps: Deps) {
   const router = createRouter();
   router.use(requestId());
   router.use(accessLog(deps.logger));
-  router.use(auth());
+  router.use(auth({ required: true }));
+  router.use(rateLimit(deps.redis, { limit: 100, windowMs: 60_000 }));
   router.mount(publicRoutes(deps));
   return router;
 }
\`\`\`

### \`src/api/public/middleware/rate-limit.spec.ts\`

New file. The clock is injected, so the window boundary is tested without waiting for it.

\`\`\`diff
+it("rejects the 101st request of a minute", async () => {
+  const clock = fakeClock("2026-11-13T10:00:00Z");
+  for (let i = 0; i < 100; i++) await hit(redis, "tok_42", clock.now());
+
+  const last = await hit(redis, "tok_42", clock.now());
+  expect(last.count).toBe(101);
+  expect(last.remaining).toBe(0);
+  expect(last.reset).toBe(60);
+});
\`\`\`

#### Automated

- [x] Unit tests pass: \`pnpm --filter api test src/api/public/middleware\`
- [x] The public router suite stays green: \`pnpm --filter api test src/api/public\`
- [x] Types check: \`pnpm typecheck\`

#### Manual

- [ ] With the flag on locally, the 101st request of a minute answers \`429\` and the 1st of the next minute answers \`200\`.

## Phase 2 tells clients where they stand

Every response carries the three headers of the IETF draft, and a \`429\` adds \`Retry-After\`. The details are in [rate-limit-headers.md](rate-limit-headers.md).

| Before | After |
| --- | --- |
| A \`200\` says nothing about any limit | A \`200\` carries \`RateLimit-Limit\`, \`RateLimit-Remaining\` and \`RateLimit-Reset\` |
| A burst is cut by the WAF with a bare \`403\` | A burst gets a \`429\` with \`Retry-After: 17\` |
| Support learns about it from a ticket | The dashboard shows rejected requests per token |

\`\`\`http
HTTP/1.1 429 Too Many Requests
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 17
Retry-After: 17
Content-Type: application/problem+json
\`\`\`

> A server **should not** send \`RateLimit-Remaining\` values that a client could use to plan a burst larger than the server can absorb.
>
> IETF draft, *RateLimit header fields for HTTP*, section 6.2

### \`src/api/public/middleware/rate-limit.ts\`

The middleware writes the headers on every response, then rejects with a problem document.

\`\`\`diff
@@ -24,7 +24,13 @@ export function rateLimit(redis: Redis, opts: Options) {
   return async (req, res, next) => {
     const state = await hit(redis, req.auth.token).catch(() => null);
     if (!state) return next(); // Redis is down: fail open
-    if (state.count > state.limit) return res.status(429).end();
+    res.set("RateLimit-Limit", String(state.limit));
+    res.set("RateLimit-Remaining", String(state.remaining));
+    res.set("RateLimit-Reset", String(state.reset));
+    if (state.count > state.limit) {
+      res.set("Retry-After", String(state.reset));
+      return res.status(429).json(problem(state));
+    }
     next();
   };
 }
\`\`\`

### \`package.json\`

The benchmark gets a script, so the numbers below can be reproduced with one command.

\`\`\`diff
   "scripts": {
     "dev": "tsx watch src/main.ts",
~    "test": "vitest run --pool=forks",
+    "bench:rate-limit": "tsx bench/rate-limit.ts",
     "typecheck": "tsc --noEmit"
   }
\`\`\`

The docs page gains one section, quoted here in full so that its wording can be reviewed with the plan:

\`\`\`\`markdown
## Limits

Each token can send **100 requests per minute**. Read \`RateLimit-Remaining\`
and slow down before it reaches zero.

\`\`\`http
HTTP/1.1 429 Too Many Requests
Retry-After: 17
\`\`\`
\`\`\`\`

#### Automated

- [ ] Headers are asserted on every public route: \`pnpm --filter api test src/api/public -t RateLimit\`
- [ ] The docs build: \`pnpm --filter docs build\`

#### Manual

- [ ] On staging, \`curl -i\` shows the three headers on a \`200\` and \`Retry-After\` on a \`429\`.

## Rollout starts in shadow mode

1. Deploy with the flag off, and watch the latency of \`auth()\` for a day.
2. Turn it on in **shadow mode**: count and log, never reject.
   - Compare the tokens that would have been rejected with the support tickets of the week.
   - Raise the limit for the three integrations we already know are noisy.
3. Reject for 10% of tokens for a day, then for everyone.
4. Remove the flag two weeks later.
`;

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {
    this.dispatchEvent(new Event("terminated"));
  }
}

function documentOf(name: string, text: string): ReaderDocument {
  return {
    id: `t1/${name}`,
    name,
    path: name,
    text,
    fingerprint: `${name}@${text.length}`,
  };
}

function research(lines: number): string {
  const text: string[] = ["# Research: rate limiting on the public API", ""];
  for (let index = 1; text.length < lines; index += 1) {
    text.push(
      index % 10 === 0
        ? `## Group ${index}`
        : `Paragraph ${index} reads the router, the auth middleware and every handler.`,
      "",
    );
  }
  return text.join("\n");
}

function lineOf(text: string, start: string): number {
  return text.split("\n").findIndex((line) => line.startsWith(start)) + 1;
}

function highlighted(): HTMLElement[] {
  return screen.queryAllByText(
    (_, element) => element?.hasAttribute("data-highlighted") === true,
  );
}

function pause(ms: number): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function openReader(document: ReaderDocument, opening: Opening = {}) {
  return render(
    <MarkdownReader
      document={document}
      view="rendered"
      lines={opening.lines ?? null}
      initialAnchor={opening.initialAnchor ?? null}
      onAnchorChange={opening.onAnchorChange ?? (() => undefined)}
      links={LINKS}
    />,
  );
}

function shownOutline(): HTMLElement {
  const edge = screen.getByRole("button", { name: "Table of contents" });
  if (edge.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(edge, { detail: 1 });
  }
  return screen.getByRole("navigation", { name: "Table of contents" });
}

async function openOutline(): Promise<HTMLElement> {
  await screen.findByRole("button", { name: "Table of contents" });
  return shownOutline();
}

function marks(): HTMLElement[] {
  return within(
    screen.getByRole("button", { name: "Table of contents" }),
  ).queryAllByText(
    (_, element) => element?.hasAttribute("data-level") === true,
  );
}

function userScroll(element: HTMLElement, top: number): void {
  fireEvent.wheel(element);
  element.scrollTop = top;
  fireEvent.scroll(element);
}

function readerWidth(width: number): void {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
}

beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  readerWidth(900);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
    500_000,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.index === undefined ? 800 : 52;
    },
  );
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    this.scrollTop = typeof options === "object" ? (options.top ?? 0) : 0;
    queueMicrotask(() => {
      fireEvent.scroll(this);
    });
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

describe("MarkdownReader reading position", () => {
  it("opens at its anchor, marks it in the outline, and reports nothing", async () => {
    const onAnchorChange = vi.fn();
    openReader(documentOf("plan.md", PLAN), {
      initialAnchor: "rollout-starts-in-shadow-mode",
      onAnchorChange,
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Rollout starts in shadow mode",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("document", { name: "plan.md" }).scrollTop,
    ).toBeGreaterThan(1000);
    const outline = await openOutline();
    expect(
      within(outline).getByRole("button", {
        name: "Rollout starts in shadow mode",
      }),
    ).toHaveAttribute("aria-current", "location");
    await pause(250);
    expect(onAnchorChange).not.toHaveBeenCalled();
  });

  it("reports the heading the user scrolled to, 160 ms after they stop", async () => {
    const onAnchorChange = vi.fn();
    openReader(documentOf("research.md", research(3000)), {
      onAnchorChange,
    });
    const document = await screen.findByRole("document", {
      name: "research.md",
    });
    vi.useFakeTimers();
    userScroll(document, 20_000);
    act(() => {
      vi.advanceTimersByTime(159);
    });
    expect(onAnchorChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onAnchorChange).toHaveBeenCalledOnce();
    const [anchor] = onAnchorChange.mock.calls[0] ?? [];
    expect(anchor).toMatch(/^group-\d+$/);
    const outline = shownOutline();
    expect(
      within(outline).getByRole("button", { current: "location" }),
    ).toHaveTextContent(`Group ${String(anchor).slice(6)}`);
  });

  it("reports a pending anchor when the reader closes before 160 ms", async () => {
    const onAnchorChange = vi.fn();
    const { unmount } = openReader(documentOf("research.md", research(3000)), {
      onAnchorChange,
    });
    const document = await screen.findByRole("document", {
      name: "research.md",
    });
    vi.useFakeTimers();
    userScroll(document, 20_000);
    act(() => {
      vi.advanceTimersByTime(50);
    });
    unmount();
    expect(onAnchorChange).toHaveBeenCalledOnce();
    expect(onAnchorChange.mock.calls[0]?.[0]).toMatch(/^group-\d+$/);
  });

  it("reports nothing on close when the anchor did not change", async () => {
    const onAnchorChange = vi.fn();
    const { unmount } = openReader(documentOf("research.md", research(3000)), {
      onAnchorChange,
    });
    await screen.findByRole("document", { name: "research.md" });
    unmount();
    expect(onAnchorChange).not.toHaveBeenCalled();
  });

  it("shows the title as the current place at the top of the document", async () => {
    openReader(documentOf("plan.md", PLAN), {
      initialAnchor: "rollout-starts-in-shadow-mode",
    });
    const outline = await openOutline();
    const title = within(outline).getByRole("button", {
      name: "Plan: rate limiting on the public API",
    });
    expect(title).not.toHaveAttribute("aria-current");
    fireEvent.click(title);
    expect(title).toHaveAttribute("aria-current", "location");
    expect(
      within(outline).getAllByRole("button", { current: "location" }),
    ).toEqual([title]);
  });

  it("marks the heading being read even when the scroll was not the user's", async () => {
    const onAnchorChange = vi.fn();
    openReader(documentOf("research.md", research(3000)), {
      onAnchorChange,
    });
    const document = await screen.findByRole("document", {
      name: "research.md",
    });
    document.scrollTop = 20_000;
    fireEvent.scroll(document);
    const outline = await openOutline();
    await waitFor(() => {
      expect(
        within(outline).getByRole("button", { current: "location" }),
      ).toHaveTextContent(/^Group \d+$/);
    });
    await pause(250);
    expect(onAnchorChange).not.toHaveBeenCalled();
  });

  it("marks the first section, not the last, when a document opens at its top", async () => {
    openReader(documentOf("plan.md", PLAN));
    const outline = await openOutline();
    const entries = within(outline).getAllByRole("button");
    expect(entries.at(-1)).not.toHaveAttribute("aria-current");
  });

  it("marks the last heading when the document is scrolled to its end", async () => {
    openReader(documentOf("plan.md", PLAN));
    const document = await screen.findByRole("document", { name: "plan.md" });
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
      3000,
    );
    document.scrollTop = 1_000_000;
    fireEvent.scroll(document);
    const outline = await openOutline();
    const entries = within(outline).getAllByRole("button");
    await waitFor(() => {
      expect(entries.at(-1)).toHaveAttribute("aria-current", "location");
    });
  });

  it("reports the top of the document as no anchor", async () => {
    const onAnchorChange = vi.fn();
    openReader(documentOf("plan.md", PLAN), {
      initialAnchor: "rollout-starts-in-shadow-mode",
      onAnchorChange,
    });
    const document = await screen.findByRole("document", { name: "plan.md" });
    await pause(20);
    userScroll(document, 0);
    await waitFor(() => {
      expect(onAnchorChange).toHaveBeenCalledWith(null);
    });
  });

  it("follows the outline: a section scrolls to it, the title back to the top", async () => {
    const onAnchorChange = vi.fn();
    openReader(documentOf("plan.md", PLAN), { onAnchorChange });
    const outline = await openOutline();
    fireEvent.click(
      within(outline).getByRole("button", {
        name: "Phase 2 tells clients where they stand",
      }),
    );
    expect(onAnchorChange).toHaveBeenLastCalledWith(
      "phase-2-tells-clients-where-they-stand",
    );
    const document = screen.getByRole("document", { name: "plan.md" });
    expect(document.scrollTop).toBeGreaterThan(1000);
    expect(document).toHaveFocus();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Phase 2 tells clients where they stand",
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(outline).getByRole("button", {
        name: "Plan: rate limiting on the public API",
      }),
    );
    expect(onAnchorChange).toHaveBeenLastCalledWith(null);
    expect(document.scrollTop).toBe(0);
  });

  it("lists files by their name in the outline, and leaves the title out of it", async () => {
    openReader(documentOf("plan.md", PLAN));
    const outline = await openOutline();
    const entries = within(outline)
      .getAllByRole("button")
      .map((entry) => entry.textContent);
    expect(entries.slice(0, 3)).toEqual([
      "Plan: rate limiting on the public API",
      "A token over its limit gets a 429, and nobody else notices",
      "The limiter sits between auth and the handlers",
    ]);
    expect(entries).toContain("rate-limit.ts");
    expect(
      within(outline).getByTitle("src/api/public/router.ts"),
    ).toHaveTextContent("router.ts");
  });

  it("shows a mark per heading in a wide reader, and no list until asked", async () => {
    openReader(documentOf("plan.md", PLAN));
    await screen.findByRole("button", { name: "Table of contents" });
    expect(marks().length).toBeGreaterThan(3);
    expect(
      screen.queryByRole("navigation", { name: "Table of contents" }),
    ).not.toBeInTheDocument();
  });

  it("shows only the edge in a narrow reader", async () => {
    readerWidth(600);
    openReader(documentOf("plan.md", PLAN));
    await screen.findByRole("button", { name: "Table of contents" });
    expect(marks()).toEqual([]);
  });

  it("shows the marks once the reader grows wide enough", async () => {
    readerWidth(600);
    const resized: ((entries: []) => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        public constructor(callback: (entries: []) => void) {
          resized.push(callback);
        }

        public observe(): void {
          return undefined;
        }

        public unobserve(): void {
          return undefined;
        }

        public disconnect(): void {
          return undefined;
        }
      },
    );
    openReader(documentOf("plan.md", PLAN));
    await screen.findByRole("button", { name: "Table of contents" });
    expect(marks()).toEqual([]);
    readerWidth(800);
    act(() => {
      for (const callback of resized) callback([]);
    });
    expect(marks().length).toBeGreaterThan(3);
  });

  it("watches the width of the reader with one observer, whatever it reads", async () => {
    let observers = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        public constructor() {
          observers += 1;
        }

        public observe(): void {
          return undefined;
        }

        public unobserve(): void {
          return undefined;
        }

        public disconnect(): void {
          return undefined;
        }
      },
    );
    const onAnchorChange = vi.fn();
    openReader(documentOf("plan.md", PLAN), { onAnchorChange });
    const outline = await openOutline();
    const before = observers;
    for (const name of [
      "Phase 2 tells clients where they stand",
      "Rollout starts in shadow mode",
    ]) {
      fireEvent.click(within(outline).getByRole("button", { name }));
    }
    await pause(20);
    expect(onAnchorChange).toHaveBeenCalledTimes(2);
    expect(observers).toBe(before);
  });

  it("shows no outline for a document without sections", async () => {
    openReader(documentOf("task.md", "Add rate limiting.\n"));
    await screen.findByText("Add rate limiting.");
    expect(
      screen.queryByRole("button", { name: "Table of contents" }),
    ).not.toBeInTheDocument();
  });
});

describe("MarkdownReader highlighted lines", () => {
  it("highlights the blocks that hold the lines, and opens on them", async () => {
    const from = lineOf(PLAN, "| Option");
    openReader(documentOf("plan.md", PLAN), {
      lines: { from, to: from + 2 },
      initialAnchor: "rollout-starts-in-shadow-mode",
    });
    await waitFor(() => {
      expect(highlighted()).toHaveLength(1);
    });
    const blocks = highlighted();
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toHaveTextContent("Fixed window");
    expect(blocks[0]).toHaveAttribute("data-edge", "first last");
    expect(
      screen.getByRole("document", { name: "plan.md" }).scrollTop,
    ).toBeGreaterThan(500);
  });

  it("opens one block above the first highlighted block, for context", async () => {
    const from = lineOf(PLAN, "| Option");
    openReader(documentOf("plan.md", PLAN), {
      lines: { from, to: from + 2 },
    });
    await waitFor(() => {
      expect(highlighted()).toHaveLength(1);
    });
    const table = Number(highlighted()[0]?.getAttribute("data-block"));
    expect(
      screen.getByText(
        (_, element) =>
          element?.getAttribute("data-block") === String(table - 1),
      ),
    ).toHaveTextContent(/^We use a fixed window per token/);
    const row = screen.getByText(
      (_, element) =>
        element?.hasAttribute("data-index") === true &&
        element.textContent.startsWith("We use a fixed window per token"),
    );
    expect(screen.getByRole("document", { name: "plan.md" }).scrollTop).toBe(
      Number.parseFloat(row.getAttribute("style")?.split(":")[1] ?? ""),
    );
  });

  it("marks the first and the last of several blocks", async () => {
    const from = lineOf(PLAN, "## A fixed window");
    openReader(documentOf("plan.md", PLAN), {
      lines: { from, to: lineOf(PLAN, "| Option") },
    });
    await waitFor(() => {
      expect(
        highlighted().map((block) => block.getAttribute("data-edge")),
      ).toEqual(["first", "", "last"]);
    });
  });

  it("highlights nothing for lines past the end", async () => {
    openReader(documentOf("plan.md", PLAN), {
      lines: { from: 9000, to: 9001 },
    });
    await screen.findByRole("heading", { level: 1 });
    expect(highlighted()).toEqual([]);
  });
});

describe("MarkdownReader conventions", () => {
  it("renders the callouts, checkboxes, Before / After table and literal fence of plan.md", async () => {
    openReader(documentOf("plan.md", PLAN), {
      initialAnchor: "phase-2-tells-clients-where-they-stand",
    });
    await screen.findByRole("heading", {
      level: 2,
      name: "Phase 2 tells clients where they stand",
    });
    expect(
      screen.getByText(
        (_, element) => element?.hasAttribute("data-before-after") === true,
      ),
    ).toHaveTextContent(/^Before After/);
    const http = screen.getAllByText(
      (_, element) =>
        element?.tagName === "CODE" &&
        element.textContent.startsWith(
          "HTTP/1.1 429 Too Many Requests\nRateLimit-Limit",
        ),
    );
    expect(http.length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "CODE" &&
          element.textContent.startsWith("## Limits"),
      ),
    ).toHaveTextContent("```http");
    expect(
      screen.getAllByRole("checkbox").every((box) => box.matches(":disabled")),
    ).toBe(true);
  });

  it("gives each callout its note role", async () => {
    openReader(documentOf("plan.md", PLAN));
    const notes = await screen.findAllByRole("note");
    expect(notes[0]).toHaveTextContent(/Ready for review/);
  });

  it("lets a wide table scroll sideways", async () => {
    openReader(
      documentOf(
        "research.md",
        "| a | b | c | d | e | f |\n|---|---|---|---|---|---|\n| 1 | 2 | 3 | 4 | 5 | 6 |\n",
      ),
    );
    await screen.findByRole("table");
    expect(
      screen.getByText(
        (_, element) => element?.hasAttribute("data-wide") === true,
      ),
    ).toHaveTextContent("a b c d e f 1 2 3 4 5 6");
  });
});
