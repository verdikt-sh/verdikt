import type { SendCoverage, SendKind, SendRule } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  notSendingText,
  readsWhoSends,
} from "~/features/insights/lib/not-sending";

type Coverage = SendCoverage["members"][number]["kinds"][number]["coverage"];

function member(
  memberId: string,
  kinds: Partial<Record<SendKind, Coverage>>,
): SendCoverage["members"][number] {
  return {
    memberId,
    name: memberId,
    kinds: Object.entries(kinds).map(([kind, coverage]) => ({
      kind,
      coverage,
    })),
  };
}

function ruled(kind: SendKind, rule: SendRule) {
  return { kind, rule, canRequire: true, isFull: false, held: null };
}

it("counts the members who do not send, not those it does not know", () => {
  expect(
    notSendingText({
      tab: "conversations",
      organisation: "Northwind",
      rules: [],
      members: [
        member("m1", { conversations: "does-not" }),
        member("m2", { conversations: "does-not", load: "does-not" }),
        member("m3", { conversations: "not-known" }),
        member("m4", { conversations: "sends" }),
      ],
    }),
  ).toBe("2 members do not send conversations.");
});

it("names the organization when it is the one that accepts none", () => {
  expect(
    notSendingText({
      tab: "overview",
      organisation: "Northwind",
      rules: [ruled("usage", "never"), ruled("frictions", "choice")],
      members: [member("m1", { usage: "does-not", frictions: "does-not" })],
    }),
  ).toBe(
    "Northwind does not accept skill and flow uses. 1 member does not send frictions.",
  );
});

it("says nothing when every member sends", () => {
  expect(
    notSendingText({
      tab: "load",
      organisation: "Northwind",
      rules: [],
      members: [member("m1", { load: "sends" })],
    }),
  ).toBeNull();
});

it("leaves alone the tabs whose figures every member feeds", () => {
  expect(readsWhoSends("comments")).toBe(false);
  expect(readsWhoSends("storage")).toBe(false);
  expect(readsWhoSends("costs")).toBe(true);
});
