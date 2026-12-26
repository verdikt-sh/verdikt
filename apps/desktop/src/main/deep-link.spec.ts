import { describe, expect, it } from "vitest";

import { appLinkOf, parseDeepLink } from "./deep-link.js";

const SERVER = "https://verdikt.northwind.dev";

const TOKEN = "k7Qm2x9RtVbA4nLpk7Qm2x9RtVbA4nLpk7Qm2x9RtVb";

const TASK_ID = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";

const DOC_LINK = `verdikt://doc?${new URLSearchParams({
  server: SERVER,
  task: TASK_ID,
  path: ".verdikt/tasks/speed-up/plan.md",
}).toString()}`;

function link(route: string, scheme = "verdikt"): string {
  const query = new URLSearchParams({ server: SERVER, token: TOKEN });
  return `${scheme}://${route}?${query.toString()}`;
}

describe("parseDeepLink", () => {
  it.each(["verdikt://open", "verdikt://open/"])("accepts %s", (raw) => {
    expect(parseDeepLink(raw, "stable")).toEqual({ route: "open" });
  });

  it.each(["join", "reset"] as const)(
    "accepts a %s access link with its server and token",
    (route) => {
      expect(parseDeepLink(link(route), "stable")).toEqual({
        route,
        server: SERVER,
        token: TOKEN,
      });
    },
  );

  it("accepts a document link with its server, task and path", () => {
    expect(parseDeepLink(DOC_LINK, "stable")).toEqual({
      route: "doc",
      server: SERVER,
      taskId: TASK_ID,
      path: ".verdikt/tasks/speed-up/plan.md",
    });
  });

  it("reads the scheme of the channel it runs on", () => {
    expect(parseDeepLink(link("join", "verdikt-dev"), "dev")).toMatchObject({
      route: "join",
    });
    expect(parseDeepLink("verdikt-test://open", "test")).toEqual({
      route: "open",
    });
  });

  it.each([
    ["another channel's scheme", "verdikt-beta://open"],
    ["another channel's access link", link("join", "verdikt-beta")],
    ["the scheme of the pages", "verdikt-app://app/"],
    ["a web URL", "https://open"],
    ["an unknown route", "verdikt://settings"],
    ["a route that only starts like a known one", "verdikt://opened"],
    ["a port", "verdikt://open:80"],
    ["a path", "verdikt://open/../../secret"],
    ["a query", "verdikt://open?next=https://evil.example"],
    ["a fragment", "verdikt://open#x"],
    ["credentials", "verdikt://user:pass@open"],
    ["a access link without its token", `verdikt://join?server=${SERVER}`],
    ["a access link with a third parameter", `${link("join")}&next=x`],
    ["a access link with a path", link("join/x")],
    ["a access link with a fragment", `${link("join")}#x`],
    ["a link too long to be ours", `verdikt://open?${"a".repeat(2048)}`],
    ["a access link too long to be ours", `${link("join")}${"a".repeat(2048)}`],
    ["a document link with a flag stuck to it", `${DOC_LINK} --flag`],
    ["a document link with a fourth parameter", `${DOC_LINK}&next=x`],
    [
      "a document link with a hostile path",
      DOC_LINK.replace("speed-up%2Fplan.md", "..%2F..%2F.ssh%2Fid.md"),
    ],
    [
      "another channel's document link",
      DOC_LINK.replace("verdikt:", "verdikt-beta:"),
    ],
    ["something that is not a URL", "open"],
    ["nothing", ""],
  ])("ignores %s", (_case, raw) => {
    expect(parseDeepLink(raw, "stable")).toBeNull();
  });
});

describe("appLinkOf", () => {
  it.each(["join", "reset"] as const)(
    "gives the page a %s link with its server and token",
    (kind) => {
      expect(appLinkOf({ route: kind, server: SERVER, token: TOKEN })).toEqual({
        kind,
        server: SERVER,
        token: TOKEN,
      });
    },
  );

  it("gives the page a document link, and nothing for a link that only opens the app", () => {
    const doc = { server: SERVER, taskId: TASK_ID, path: "plan.md" };

    expect(appLinkOf({ route: "doc", ...doc })).toEqual({
      kind: "doc",
      ...doc,
    });
    expect(appLinkOf({ route: "open" })).toBeNull();
  });
});
