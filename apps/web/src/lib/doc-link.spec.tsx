import type { ServerConnection } from "@repo/sdk";
import { describe, expect, it, vi } from "vitest";

import { buildDocUrl, parseDocUrl, refusalOf } from "~/lib/doc-link";

const LINK = {
  server: "https://verdikt.northwind.dev",
  taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
  path: ".verdikt/tasks/speed-up/plan v2.md",
};

const CONNECTION: ServerConnection = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "ada@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
};

describe("refusalOf", () => {
  it("refuses in solo first, even while paused or from another server", () => {
    expect(
      refusalOf(
        { ...LINK, server: "https://verdikt.acme-corp.io" },
        { connection: null, paused: true },
      ),
    ).toEqual({ kind: "solo" });
  });

  it("refuses while paused before it compares the servers", () => {
    expect(
      refusalOf(
        { ...LINK, server: "https://verdikt.acme-corp.io" },
        { connection: CONNECTION, paused: true },
      ),
    ).toEqual({ kind: "paused" });
  });

  it("refuses a link from another server without keeping its host or mine", () => {
    expect(
      refusalOf(
        { ...LINK, server: "https://verdikt.acme-corp.io:8443" },
        { connection: CONNECTION, paused: false },
      ),
    ).toEqual({ kind: "other-organisation" });
  });

  it.each([
    ["another scheme", "http://verdikt.northwind.dev"],
    ["another port", "https://verdikt.northwind.dev:8443"],
    ["a subdomain", "https://eu.verdikt.northwind.dev"],
  ])("compares the origin strictly: %s is another server", (_case, server) => {
    expect(
      refusalOf({ ...LINK, server }, { connection: CONNECTION, paused: false }),
    ).toMatchObject({ kind: "other-organisation" });
  });

  it.each([
    ["an https server", CONNECTION],
    [
      "an http server",
      {
        ...CONNECTION,
        server: { origin: "http://localhost:8787", host: "localhost:8787" },
      },
    ],
  ])(
    "lets a link pasted without its scheme through by its host alone, on %s",
    (_case, connection) => {
      const pasted = parseDocUrl(
        `${connection.server.host}/d/${LINK.taskId}/plan.md`,
      );

      expect(pasted).not.toBeNull();
      expect(
        refusalOf(pasted ?? LINK, { connection, paused: false }),
      ).toBeNull();
    },
  );

  it.each([
    ["another host", "verdikt.acme-corp.io"],
    ["another port", "verdikt.northwind.dev:8443"],
    ["a subdomain", "eu.verdikt.northwind.dev"],
  ])("refuses a link pasted without its scheme from %s", (_case, host) => {
    const pasted = parseDocUrl(`${host}/d/${LINK.taskId}/plan.md`);

    expect(
      refusalOf(pasted ?? LINK, { connection: CONNECTION, paused: false }),
    ).toEqual({ kind: "other-organisation" });
  });

  it("lets a link of my server through to the search", () => {
    expect(
      refusalOf(LINK, { connection: CONNECTION, paused: false }),
    ).toBeNull();
  });
});

describe("buildDocUrl", () => {
  it("writes the https link of the document page, each segment encoded and its slashes kept", () => {
    expect(buildDocUrl(LINK)).toBe(
      "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/.verdikt/tasks/speed-up/plan%20v2.md",
    );
  });

  it("encodes accents, # and ? inside a segment", () => {
    expect(buildDocUrl({ ...LINK, path: "notes/résumé #2?.md" })).toBe(
      "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/notes/r%C3%A9sum%C3%A9%20%232%3F.md",
    );
  });

  it("writes no link longer than 2048 characters", () => {
    const fits = `${"a".repeat(2048 - 72)}.md`;

    expect(buildDocUrl({ ...LINK, path: fits })).toHaveLength(2048);
    expect(buildDocUrl({ ...LINK, path: `a${fits}` })).toBeNull();
  });
});

describe("parseDocUrl", () => {
  const PAGE =
    "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";

  it.each([
    LINK,
    { ...LINK, path: "notes/résumé #2?.md" },
    { ...LINK, path: "report.html" },
    { ...LINK, server: "http://localhost:8787" },
  ])("reads back the link buildDocUrl writes for $path", (link) => {
    expect(parseDocUrl(buildDocUrl(link) ?? "")).toEqual(link);
  });

  it("does not parse text without /d/, nor a /d/ link of another scheme, so a ⌘K keystroke costs nothing", () => {
    const parse = vi.spyOn(URL, "parse");
    try {
      expect(parseDocUrl("rate limiting")).toBeNull();
      expect(parseDocUrl("verdikt.northwind.dev/plan.md")).toBeNull();
      expect(parseDocUrl("https://verdikt.northwind.dev/join/abc")).toBeNull();
      expect(parseDocUrl("ftp://verdikt.northwind.dev/d/x/plan.md")).toBeNull();
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

  it("reads a link pasted without its scheme as soon as it holds /d/, marked so", () => {
    expect(
      parseDocUrl(` verdikt.example.dev/d/${LINK.taskId}/docs/plan%20v2.md `),
    ).toEqual({
      server: "https://verdikt.example.dev",
      taskId: LINK.taskId,
      path: "docs/plan v2.md",
      schemeless: true,
    });
    expect(parseDocUrl(`localhost:8787/d/${LINK.taskId}/plan.md`)).toEqual({
      server: "https://localhost:8787",
      taskId: LINK.taskId,
      path: "plan.md",
      schemeless: true,
    });
  });

  it("tolerates spaces around the pasted link", () => {
    expect(parseDocUrl(`  ${PAGE}/plan.md \n`)).toEqual({
      server: LINK.server,
      taskId: LINK.taskId,
      path: "plan.md",
    });
  });

  it.each([
    ["ordinary text", "rate limiting"],
    ["a URL with spaces inside", "see https://x.dev/d/a/b.md"],
    [
      "a link without its scheme after other words",
      "see verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    [
      "a link without its scheme to an id that is not a uuid",
      "verdikt.northwind.dev/d/c1/plan.md",
    ],
    [
      "a link without its host",
      "/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    [
      "a link without its scheme holding credentials",
      "ada:pw@verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    ["another route", "https://verdikt.northwind.dev/join/abc"],
    ["a page with no document", `${PAGE}/`],
    ["an id that is not a uuid", "https://verdikt.northwind.dev/d/c1/plan.md"],
    ["a dot segment", `${PAGE}/notes/%2E%2E/plan.md`],
    ["an encoded slash", `${PAGE}/notes%2Fplan.md`],
    ["an encoded backslash", `${PAGE}/notes%5Cplan.md`],
    ["a control character", `${PAGE}/plan%00.md`],
    ["an empty segment", `${PAGE}/notes//plan.md`],
    ["a broken escape", `${PAGE}/plan%E0.md`],
    ["another extension", `${PAGE}/plan.txt`],
    ["a query", `${PAGE}/plan.md?x=1`],
    ["a hash", `${PAGE}/plan.md#top`],
    [
      "credentials",
      "https://ada:pw@verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    [
      "the scheme form",
      `verdikt://doc?server=${LINK.server}&task=${LINK.taskId}&path=plan.md`,
    ],
    [
      "another protocol",
      "ftp://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    ["a link longer than 2048 characters", `${PAGE}/${"a".repeat(2048)}.md`],
  ])("reads no link from %s", (_case, text) => {
    expect(parseDocUrl(text)).toBeNull();
  });
});

const SHARED_PATH_CASES: readonly [string, boolean][] = [
  [".verdikt/tasks/a/plan.md", true],
  ["docs/guide.html", true],
  ["docs/REPORT.MD", true],
  ["notes/résumé #2?.md", true],
  ["docs/50%.md", true],
  ["docs/pl\u0085an.md", true],
  ["docs/pl an.md", true],
  [`${"p".repeat(1021)}.md`, true],
  [`${"p".repeat(1022)}.md`, false],
  ["", false],
  ["/etc/plan.md", false],
  ["docs\\plan.md", false],
  ["docs/pl\u0000an.md", false],
  ["docs/pl\nan.md", false],
  ["docs/pl\u001fan.md", false],
  ["docs/pl\u007fan.md", false],
  ["docs/%2e%2e/plan.md", false],
  ["docs%2Fplan.md", false],
  ["docs%5cplan.md", false],
  ["docs%00plan.md", false],
  ["docs//plan.md", false],
  ["docs/plan.md/", false],
  ["./plan.md", false],
  ["docs/../plan.md", false],
  ["docs/plan.txt", false],
  ["md", false],
];

it.each(SHARED_PATH_CASES)(
  "reads back the path %j: %s, like documentPathRefusal on the server (keep this table equal to the one in packages/server-contract/test/document-path.spec.ts)",
  (path, accepted) => {
    const link = { ...LINK, path };

    expect(parseDocUrl(buildDocUrl(link) ?? "")).toEqual(
      accepted ? link : null,
    );
  },
);
