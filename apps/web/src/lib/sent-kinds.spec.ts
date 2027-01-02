import type { SendKind, SendRule } from "@repo/sdk";
import { expect, it } from "vitest";

import { scopeSettings, storageChoices } from "~/__tests__/device-storage";
import { kindsSentTo, sentLines } from "~/lib/sent-kinds";

type Ask = Parameters<typeof sentLines>[0];

type Scope = NonNullable<Ask["choices"]>["scopes"][number];

const NOTHING_LEFT_OUT: ReadonlySet<SendKind> = new Set();

function choicesOf(chosenSend: Scope["chosenSend"]): Ask["choices"] {
  return {
    scopes: [
      { scope: "default", keeps: [], chosenKeep: [], sends: [], chosenSend },
    ],
  } as never;
}

function whenOf(ask: Partial<Ask>): Record<string, string> {
  return Object.fromEntries(
    sentLines({
      rules: null,
      choices: null,
      leavesOut: NOTHING_LEFT_OUT,
      ...ask,
    }).map(({ name, when }) => [name, when]),
  );
}

function ruled(kind: SendKind, rule: SendRule) {
  return { kind, rule };
}

it("lists everything that is sent by the usual rules when none are known", () => {
  expect(whenOf({})).toEqual({
    "Tasks, comments and labels": "Always",
    Documents: "Always",
    Costs: "Always",
    Conversations: "Always",
    "Subagents and large results": "Your choice, off",
    "Skill and flow uses": "Always",
    Frictions: "Always",
    "Load of the computer": "Your choice, off",
  });
});

it("follows the rules of the organization, and leaves out what it refuses", () => {
  const lines = whenOf({
    rules: [ruled("documents", "choice"), ruled("costs", "never")],
  });

  expect(lines).toMatchObject({
    Documents: "Your choice, on",
    "Load of the computer": "Your choice, off",
  });
  expect(lines).not.toHaveProperty("Costs");
});

it("reads a kind the organization does not name by its usual rule, and never requires the load", () => {
  expect(
    whenOf({ rules: [ruled("load", "required"), ruled("costs", "choice")] }),
  ).toMatchObject({
    Documents: "Always",
    Costs: "Your choice, on",
    "Load of the computer": "Your choice, off",
  });
});

it("says the choice already made for every organization", () => {
  expect(
    whenOf({
      rules: [ruled("documents", "choice"), ruled("load", "choice")],
      choices: choicesOf([
        { kind: "documents", sends: false },
        { kind: "load", sends: true },
      ]),
    }),
  ).toMatchObject({
    Documents: "Your choice, off",
    "Load of the computer": "Your choice, on",
  });
});

it("sends the rest of a conversation only with the conversation", () => {
  expect(
    whenOf({
      rules: [ruled("conversations", "choice"), ruled("side", "choice")],
      choices: choicesOf([
        { kind: "conversations", sends: false },
        { kind: "side", sends: true },
      ]),
    }),
  ).toMatchObject({ "Subagents and large results": "Your choice, off" });
});

it("leaves out what the server never copies", () => {
  expect(whenOf({ leavesOut: new Set(["conversations"]) })).not.toHaveProperty(
    "Conversations",
  );
});

it("names the kinds sent to an organization, without conversations when its server keeps none", () => {
  const choices = storageChoices([
    scopeSettings("northwind", { rules: { costs: "never", side: "required" } }),
  ]);

  expect(
    kindsSentTo(choices, { orgId: "northwind", copiesConversations: true }),
  ).toEqual(
    new Set(["documents", "conversations", "side", "usage", "frictions"]),
  );
  expect(
    kindsSentTo(choices, { orgId: "northwind", copiesConversations: false }),
  ).toEqual(new Set(["documents", "usage", "frictions"]));
});

it("does not claim to know what is sent before everything is read", () => {
  const known = scopeSettings("northwind");
  const unreadable = {
    ...known,
    sends: known.sends.map((answer) => ({
      ...answer,
      decidedBy: "unreadable" as const,
    })),
  };
  const asked = { orgId: "northwind", copiesConversations: true };

  expect(kindsSentTo(null, asked)).toBeNull();
  expect(kindsSentTo(storageChoices(), asked)).toBeNull();
  expect(kindsSentTo(storageChoices([unreadable]), asked)).toBeNull();
  expect(
    kindsSentTo(storageChoices([known]), {
      ...asked,
      copiesConversations: null,
    }),
  ).toBeNull();
});
