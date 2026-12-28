import { accessLinkIn } from "@repo/host/command/access-links";
import { describe, expect, it } from "vitest";

const SERVER = "https://verdikt.example.com";

describe("a link to an organization", () => {
  it("is an invitation or a new password", () => {
    expect(accessLinkIn(` ${SERVER}/invite/k7Qm-2x_9 `)).toEqual({
      kind: "join",
      server: SERVER,
      token: "k7Qm-2x_9",
    });
    expect(accessLinkIn(`${SERVER}/reset/abc`)).toEqual({
      kind: "reset",
      server: SERVER,
      token: "abc",
    });
  });

  it.each([
    "",
    "verdikt.example.com",
    `${SERVER}/`,
    `${SERVER}/invite/`,
    `${SERVER}/invite/a/b`,
    `${SERVER}/invite/abc?next=x`,
    `${SERVER}/invite/abc#x`,
    "https://ada:pw@verdikt.example.com/invite/abc",
    "ftp://verdikt.example.com/invite/abc",
  ])("refuses %s", (text) => {
    expect(() => accessLinkIn(text)).toThrow("no link to an organization");
  });
});
