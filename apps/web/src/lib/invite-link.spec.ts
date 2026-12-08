import { describe, expect, it } from "vitest";

import { parseInviteLink } from "~/lib/invite-link";

const TOKEN = "Zk7Qm2x9RtVbA4nLpW3eYc8uHs6dFj1oGa5iKq0rT2v";

const LINK = `https://verdikt.northwind.dev/invite/${TOKEN}`;

describe("parseInviteLink", () => {
  it("reads the server and the token of the link the server wrote in its logs", () => {
    expect(parseInviteLink(LINK)).toEqual({
      kind: "join",
      server: "https://verdikt.northwind.dev",
      token: TOKEN,
    });
  });

  it.each([
    ["spaces and a line break around it", `  ${LINK}\n`],
    [
      "a server on this device, over http",
      `http://localhost:3000/invite/${TOKEN}`,
    ],
    ["a port", `https://verdikt.northwind.dev:8443/invite/${TOKEN}`],
  ])("reads a link with %s", (_case, text) => {
    expect(parseInviteLink(text)).toMatchObject({
      kind: "join",
      token: TOKEN,
    });
  });

  it("keeps the port in the server", () => {
    expect(
      parseInviteLink(`https://verdikt.northwind.dev:8443/invite/${TOKEN}`)
        ?.server,
    ).toBe("https://verdikt.northwind.dev:8443");
  });

  it.each([
    ["nothing", ""],
    ["blank text", "   "],
    ["a server address alone", "https://verdikt.northwind.dev"],
    ["a reset link", `https://verdikt.northwind.dev/reset/${TOKEN}`],
    [
      "a document link",
      "https://verdikt.northwind.dev/d/0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d/plan.md",
    ],
    [
      "a token cut short",
      `https://verdikt.northwind.dev/invite/${TOKEN.slice(1)}`,
    ],
    [
      "a token with a character base64url lacks",
      `https://verdikt.northwind.dev/invite/${TOKEN.slice(1)}+`,
    ],
    [
      "a path under the invite page",
      `https://verdikt.northwind.dev/invite/${TOKEN}/more`,
    ],
    [
      "a server under a path",
      `https://verdikt.northwind.dev/verdikt/invite/${TOKEN}`,
    ],
    ["a query", `${LINK}?from=logs`],
    ["a fragment", `${LINK}#owner`],
    [
      "credentials",
      `https://marie:secret@verdikt.northwind.dev/invite/${TOKEN}`,
    ],
    ["another scheme", `ftp://verdikt.northwind.dev/invite/${TOKEN}`],
    ["no scheme", `verdikt.northwind.dev/invite/${TOKEN}`],
    ["text around the link", `Open this link: ${LINK}`],
    [
      "the app's own link",
      `verdikt://join?server=https%3A%2F%2Fverdikt.northwind.dev&token=${TOKEN}`,
    ],
  ])("refuses %s", (_case, text) => {
    expect(parseInviteLink(text)).toBeNull();
  });

  it("refuses a text too long to be a link without reading it", () => {
    expect(
      parseInviteLink(`https://${"a".repeat(2100)}.dev/invite/${TOKEN}`),
    ).toBeNull();
  });
});
