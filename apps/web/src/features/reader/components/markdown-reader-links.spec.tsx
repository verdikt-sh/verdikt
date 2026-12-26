import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type {
  PathTarget,
  ReaderDocument,
  ReaderLinks,
  ResolvedPaths,
} from "~/features/reader/lib/reader-document";

const notified = vi.hoisted(() => vi.fn());

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: notified, notifyFailure: failureNoticeOn(notified) };
});

vi.mock("~/features/reader/lib/mermaid/page-diagram-engine", () => ({
  diagramEngine: () => ({
    known: () => null,
    lastOf: () => null,
    draw: () => Promise.resolve(null),
  }),
}));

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

const RESEARCH = `# Research: rate limiting on the public API

## The public API is one folder, one file per handler

Each group has its folder and each route its file, named after its handler. The customer-facing page, \`docs/rate-limits.md:12-14\`, already settles the unit of a reset, seconds from now, but says nothing of the limits themselves; a page such as \`docs/limits.md\` does not exist yet. Its one figure is \`docs/img/rate-limit-flow.png\`.

\`\`\`text
src/api/public/
├── router.ts               createPublicRouter(), the only mount point
├── middleware/
│   ├── auth.ts             bearer token to organisation and scopes
│   └── validate.ts
└── …                       9 more groups
\`\`\`

## Three things already behave like limits

| Where | What it caps | Value | Scope | Answer when hit | Counted in | Since |
| --- | --- | ---: | --- | --- | --- | --- |
| WAF rule \`public-api-ip\` | Requests | 2,000 / min | IP address | \`403\`, no body | Load balancer | 2023 |
| \`paginate()\` | Page size | 100 | Request | Silently clamped | Nowhere | 2022 |

The billing service has its own quota counters in Redis, in \`src/billing/quota.ts:8-14\`. See [the draft](https://example.com/draft), [the rollout](#three-things-already-behave-like-limits), [the limits page](docs/rate-limits.md), [the old page](docs/limits.md), [a lost part](#nowhere) and [the API team](mailto:api@example.com).
`;

const workers: FakeWorker[] = [];

function resolvedOf(
  entries: readonly (readonly [string, PathTarget])[],
): ResolvedPaths {
  return new Map(
    entries.map(([path, target]) => [path, { path, target }] as const),
  );
}

const KNOWN = resolvedOf([
  ["src/api/public/router.ts", "tab"],
  ["src/api/public/middleware/auth.ts", "tab"],
  ["src/api/public/middleware/rate-limit.ts", "tab"],
  ["docs/rate-limits.md", "tab"],
  ["src/billing/quota.ts", "editor"],
  ["package.json", "editor"],
]);

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public constructor() {
    super();
    workers.push(this);
  }

  public postMessage(request: EngineRequest): void {
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {
    workers.splice(workers.indexOf(this), 1);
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

function linksOf(overrides: Partial<ReaderLinks> = {}) {
  const resolvePaths = vi.fn((paths: readonly string[]) =>
    Promise.resolve(
      new Map([...KNOWN].filter(([path]) => paths.includes(path))),
    ),
  );
  return {
    resolvePaths,
    onOpenPath: vi.fn(),
    onOpenLink: vi.fn(),
    editorName: "Zed",
    rootLabel: "~/code/api",
    ...overrides,
  };
}

async function openReader(
  document: ReaderDocument,
  options: { links: ReaderLinks; initialAnchor?: string | null },
) {
  vi.resetModules();
  const { MarkdownReader } =
    await import("~/features/reader/components/markdown-reader");
  return render(
    <MarkdownReader
      document={document}
      view="rendered"
      lines={null}
      initialAnchor={options.initialAnchor ?? null}
      onAnchorChange={() => undefined}
      links={options.links}
    />,
  );
}

function routerCard(): HTMLElement {
  return screen.getByRole("region", {
    name: "Changes to src/api/public/router.ts",
  });
}

beforeAll(async () => {
  await import("~/features/reader/components/markdown-reader");
  await createEngineHandler()({
    id: 0,
    kind: "parse",
    fingerprint: "warm",
    text: `${PLAN}\n${RESEARCH}`,
    folder: "",
  });
}, 60_000);

beforeEach(() => {
  workers.length = 0;
  notified.mockClear();
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
    100_000,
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

describe("MarkdownReader links", () => {
  it("asks once, with every path of the document, which of them exist", async () => {
    const links = linksOf();
    const { rerender } = await openReader(documentOf("research.md", RESEARCH), {
      links,
    });
    await screen.findByRole("link", { name: "docs/rate-limits.md:12-14" });
    rerender(<></>);
    expect(links.resolvePaths).toHaveBeenCalledOnce();
    expect(links.resolvePaths).toHaveBeenCalledWith([
      "docs/rate-limits.md",
      "docs/limits.md",
      "docs/img/rate-limit-flow.png",
      "src/billing/quota.ts",
    ]);
  });

  it("asks once per document, even when the reader comes back to it", async () => {
    const links = linksOf();
    const research = documentOf("research.md", RESEARCH);
    const notes = documentOf("notes.md", "# Notes\n\nSee `package.json`.\n");
    const { rerender } = await openReader(research, { links });
    await screen.findByRole("link", { name: "docs/rate-limits.md:12-14" });
    const { MarkdownReader } =
      await import("~/features/reader/components/markdown-reader");
    const reader = (document: ReaderDocument) => (
      <MarkdownReader
        document={document}
        view="rendered"
        lines={null}
        initialAnchor={null}
        onAnchorChange={() => undefined}
        links={links}
      />
    );
    rerender(reader(notes));
    await screen.findByRole("link", { name: "package.json" });
    rerender(reader(research));
    expect(
      screen.getByRole("link", { name: "docs/rate-limits.md:12-14" }),
    ).toBeInTheDocument();
    expect(links.resolvePaths).toHaveBeenCalledTimes(2);
  });

  it("asks again after a refusal", async () => {
    const resolvePaths = vi
      .fn<ReaderLinks["resolvePaths"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(resolvedOf([["package.json", "editor"]]));
    const links = linksOf({ resolvePaths });
    const notes = documentOf("notes.md", "# Notes\n\nSee `package.json`.\n");
    const { rerender } = await openReader(notes, { links });
    await waitFor(() => {
      expect(resolvePaths).toHaveBeenCalledOnce();
    });
    rerender(<></>);
    const { MarkdownReader } =
      await import("~/features/reader/components/markdown-reader");
    rerender(
      <MarkdownReader
        document={notes}
        view="rendered"
        lines={null}
        initialAnchor={null}
        onAnchorChange={() => undefined}
        links={links}
      />,
    );
    expect(
      await screen.findByRole("link", { name: "package.json" }),
    ).toBeInTheDocument();
    expect(resolvePaths).toHaveBeenCalledTimes(2);
  });

  it("leaves a path that does not exist as plain code", async () => {
    await openReader(documentOf("research.md", RESEARCH), { links: linksOf() });
    await screen.findByRole("link", { name: "docs/rate-limits.md:12-14" });
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "CODE" &&
          element.textContent === "docs/limits.md",
      ),
    ).not.toHaveAttribute("role");
    expect(
      screen.queryByRole("link", { name: "docs/limits.md" }),
    ).not.toBeInTheDocument();
  });

  it("opens a resolved path with its lines, by a click or by Enter", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    const reference = await screen.findByRole("link", {
      name: "docs/rate-limits.md:12-14",
    });
    fireEvent.click(reference);
    expect(links.onOpenPath).toHaveBeenLastCalledWith(
      KNOWN.get("docs/rate-limits.md"),
      {
        from: 12,
        to: 14,
      },
    );
    fireEvent.keyDown(
      screen.getByRole("link", { name: "src/billing/quota.ts:8-14" }),
      { key: "Enter" },
    );
    expect(links.onOpenPath).toHaveBeenLastCalledWith(
      KNOWN.get("src/billing/quota.ts"),
      {
        from: 8,
        to: 14,
      },
    );
    fireEvent.keyDown(reference, { key: "a" });
    expect(links.onOpenPath).toHaveBeenCalledTimes(2);
  });

  it("hands a web link to the host, and keeps an anchor inside the document", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    fireEvent.click(await screen.findByRole("link", { name: "the draft" }));
    expect(links.onOpenLink).toHaveBeenCalledWith("https://example.com/draft");
    fireEvent.click(screen.getByRole("link", { name: "the rollout" }));
    expect(links.onOpenLink).toHaveBeenCalledOnce();
    expect(links.onOpenPath).not.toHaveBeenCalled();
  });

  it("opens a relative link to a file that exists, without its lines", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    const page = await screen.findByRole("link", { name: "the limits page" });
    await waitFor(() => {
      expect(page).toHaveAttribute("data-target", "tab");
    });
    fireEvent.click(page);
    expect(links.onOpenPath).toHaveBeenCalledWith(
      KNOWN.get("docs/rate-limits.md"),
      null,
    );
  });

  it("hands a mail address to the host", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    fireEvent.click(await screen.findByRole("link", { name: "the API team" }));
    expect(links.onOpenLink).toHaveBeenCalledWith("mailto:api@example.com");
  });

  it("shows a link the reader cannot follow as plain text", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    await screen.findByRole("link", { name: "the limits page" });
    expect(
      screen.queryByRole("link", { name: "the old page" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "a lost part" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("the old page"));
    fireEvent.click(screen.getByText("a lost part"));
    expect(screen.getByText("the old page")).not.toHaveAttribute("tabindex");
    expect(links.onOpenPath).not.toHaveBeenCalled();
    expect(links.onOpenLink).not.toHaveBeenCalled();
  });

  it("keeps every other click on a link inside the reader, and does nothing with it", async () => {
    const links = linksOf();
    await openReader(documentOf("research.md", RESEARCH), { links });
    await screen.findByRole("link", { name: "docs/rate-limits.md:12-14" });
    expect(
      fireEvent.click(screen.getByRole("link", { name: "the draft" })),
    ).toBe(false);
    fireEvent.keyDown(screen.getByRole("link", { name: "the draft" }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByText("docs/img/", { exact: false }));
    expect(links.onOpenPath).not.toHaveBeenCalled();
    expect(links.onOpenLink).toHaveBeenCalledOnce();
  });

  it("follows a relative link from the folder of the document", async () => {
    const links = linksOf({
      resolvePaths: vi.fn(() =>
        Promise.resolve(
          resolvedOf([
            ["docs/x/y.md", "tab"],
            ["docs/z.md", "tab"],
            ["src/a.ts", "editor"],
          ]),
        ),
      ),
    });
    await openReader(
      {
        ...documentOf(
          "plan.md",
          "# Plan\n\nSee [y](./y.md), [z](../z.md), [up](../../../w.md) and `src/a.ts`.\n",
        ),
        path: "docs/x/plan.md",
      },
      { links },
    );
    fireEvent.click(await screen.findByRole("link", { name: "y" }));
    expect(links.onOpenPath).toHaveBeenLastCalledWith(
      { path: "docs/x/y.md", target: "tab" },
      null,
    );
    fireEvent.click(screen.getByRole("link", { name: "z" }));
    expect(links.onOpenPath).toHaveBeenLastCalledWith(
      { path: "docs/z.md", target: "tab" },
      null,
    );
    fireEvent.click(screen.getByRole("link", { name: "src/a.ts" }));
    expect(links.onOpenPath).toHaveBeenLastCalledWith(
      { path: "src/a.ts", target: "editor" },
      null,
    );
    expect(links.resolvePaths).toHaveBeenCalledWith([
      "docs/x/y.md",
      "docs/z.md",
      "src/a.ts",
    ]);
    expect(screen.queryByRole("link", { name: "up" })).not.toBeInTheDocument();
  });

  it("shows no link and no message when the paths cannot be resolved", async () => {
    const links = linksOf({
      resolvePaths: vi.fn(() => Promise.reject(new Error("offline"))),
    });
    await openReader(documentOf("research.md", RESEARCH), { links });
    await screen.findByRole("heading", { level: 2, name: /one folder/ });
    await waitFor(() => {
      expect(links.resolvePaths).toHaveBeenCalledOnce();
    });
    expect(
      screen.queryByRole("link", { name: "docs/rate-limits.md:12-14" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("opens the file of a change card at its first changed line", async () => {
    const links = linksOf();
    await openReader(documentOf("plan.md", PLAN), {
      links,
      initialAnchor: "src-api-public-router-ts",
    });
    await waitFor(() => {
      expect(
        within(routerCard()).getByRole("button", { name: /Open file/ }),
      ).toBeInTheDocument();
    });
    const card = routerCard();
    const open = within(card).getByRole("button", { name: /Open file/ });
    expect(
      within(card).getByRole("heading", {
        level: 3,
        name: "src/api/public/router.ts",
      }),
    ).toBeInTheDocument();
    expect(within(card).getByText("+2")).toBeInTheDocument();
    expect(within(card).getByText("−1")).toBeInTheDocument();
    expect(open).toHaveAttribute("title", "Opens in a tab");
    fireEvent.click(open);
    expect(links.onOpenPath).toHaveBeenCalledWith(
      KNOWN.get("src/api/public/router.ts"),
      {
        from: 12,
        to: 12,
      },
    );
  });
});

describe("MarkdownReader change cards", () => {
  it("counts only what a diff removes, and opens the file in the editor", async () => {
    const links = linksOf();
    await openReader(
      documentOf(
        "plan.md",
        '# Plan\n\n### `package.json`\n\n```diff\n-  "old": "1"\n```\n',
      ),
      { links },
    );
    const card = await screen.findByRole("region", {
      name: "Changes to package.json",
    });
    expect(within(card).getByText("−1")).toBeInTheDocument();
    expect(within(card).queryByText(/^\+/)).not.toBeInTheDocument();
    const open = await within(card).findByRole("button", {
      name: /Open file/,
    });
    expect(open).toHaveAttribute("title", "Opens in Zed");
    fireEvent.click(open);
    expect(links.onOpenPath).toHaveBeenCalledWith(
      KNOWN.get("package.json"),
      null,
    );
  });
});

describe("MarkdownReader link tooltip", () => {
  it("waits 300 ms on a hover, then names the file, its lines and where it opens", async () => {
    await openReader(documentOf("research.md", RESEARCH), { links: linksOf() });
    const reference = await screen.findByRole("link", {
      name: "docs/rate-limits.md:12-14",
    });
    vi.useFakeTimers();
    fireEvent.mouseOver(reference);
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "~/code/api/docs/rate-limits.mdLines 12–14 · Opens in a tab",
    );
    fireEvent.mouseOver(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows at once on focus, names the editor, and closes on a click", async () => {
    await openReader(documentOf("research.md", RESEARCH), { links: linksOf() });
    const reference = await screen.findByRole("link", {
      name: "src/billing/quota.ts:8-14",
    });
    act(() => {
      reference.focus();
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Lines 8–14 · Opens in Zed",
    );
    expect(reference).toHaveAccessibleDescription(
      "~/code/api/src/billing/quota.tsLines 8–14 · Opens in Zed",
    );
    fireEvent.click(reference);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("names a single line, closes on a scroll, and shows the bare path without a root", async () => {
    const links = linksOf();
    Reflect.deleteProperty(links, "rootLabel");
    await openReader(
      documentOf(
        "notes.md",
        "# Notes\n\nSee `package.json:12` and `package.json`.\n",
      ),
      { links },
    );
    const line = await screen.findByRole("link", { name: "package.json:12" });
    act(() => {
      line.focus();
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "package.jsonLine 12 · Opens in Zed",
    );
    fireEvent.scroll(screen.getByRole("document", { name: "notes.md" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    act(() => {
      screen.getByRole("link", { name: "package.json" }).focus();
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      /^package\.jsonOpens in Zed$/,
    );
    act(() => {
      screen.getByRole("link", { name: "package.json" }).blur();
    });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});

describe("MarkdownReader code blocks", () => {
  it("copies a code block, says so for 1.4 s, and notifies", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await openReader(
      documentOf("notes.md", "# Notes\n\n```bash\npnpm test\n```\n"),
      { links: linksOf() },
    );
    expect(await screen.findByText("Shell")).toBeInTheDocument();
    const copy = screen.getByRole("button", { name: "Copy code" });
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith("pnpm test");
    expect(await within(copy).findByText("Copied")).toBeInTheDocument();
    expect(notified).toHaveBeenCalledWith("READER.CODE_COPIED");
    await waitFor(() => {
      expect(within(copy).getByText("Copy")).toBeInTheDocument();
    });
  });

  it("says the code was not copied when the clipboard refuses", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("denied")));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await openReader(documentOf("notes.md", "# Notes\n\n```\nplain\n```\n"), {
      links: linksOf(),
    });
    expect(await screen.findByText("Text")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await waitFor(() => {
      expect(notified).toHaveBeenCalledWith("READER.CODE_NOT_COPIED");
    });
    expect(writeText).toHaveBeenCalledOnce();
    expect(notified).not.toHaveBeenCalledWith("READER.CODE_COPIED");
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });

  it("draws a file tree without a language label", async () => {
    await openReader(documentOf("research.md", RESEARCH), { links: linksOf() });
    expect(await screen.findByText(/├── router\.ts/)).toBeInTheDocument();
    expect(screen.queryByText("Text")).not.toBeInTheDocument();
  });
});
