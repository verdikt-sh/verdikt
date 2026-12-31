import { describe, expect, it } from "vitest";

import {
  resolveSend,
  SEND_CHOICE_DEFAULTS,
  SEND_KINDS,
  SEND_RULE_DEFAULTS,
  SEND_RULES,
  type SendChoices,
  type SendKind,
  type SendRule,
  sendRuleOf,
} from "../src/send-rule.js";

const ANSWERS = [null, true, false] as const;

function given(kind: SendKind, answer: boolean | null): SendChoices {
  return answer === null ? {} : { [kind]: answer };
}

function expected({
  kind,
  rule,
  own,
  byDefault,
}: {
  kind: SendKind;
  rule: SendRule | null;
  own: boolean | null;
  byDefault: boolean | null;
}): boolean {
  const asked = rule ?? SEND_RULE_DEFAULTS[kind];
  const applied = kind === "load" && asked === "required" ? "choice" : asked;
  if (applied === "required") return true;
  if (applied === "never") return false;
  return own ?? byDefault ?? SEND_CHOICE_DEFAULTS[kind];
}

const CASES = SEND_KINDS.flatMap((kind) =>
  [null, ...SEND_RULES].flatMap((rule) =>
    ANSWERS.flatMap((own) =>
      ANSWERS.map((byDefault) => ({ kind, rule, own, byDefault })),
    ),
  ),
);

describe("resolveSend", () => {
  it.each(CASES)(
    "answers for $kind, rule $rule, own choice $own, default choice $byDefault",
    (one) => {
      const { kind, rule, own, byDefault } = one;
      const answer = resolveSend({
        kind,
        isPersonal: false,
        rules: {
          ...(kind === "side" ? { conversations: "required" } : {}),
          ...(rule === null ? {} : { [kind]: rule }),
        },
        own: given(kind, own),
        defaults: given(kind, byDefault),
      });

      expect(answer.sends).toBe(expected(one));
    },
  );

  it.each(CASES)(
    "never sends $kind of a personal task, rule $rule, own choice $own, default choice $byDefault",
    ({ kind, rule, own, byDefault }) => {
      expect(
        resolveSend({
          kind,
          isPersonal: true,
          rules: rule === null ? {} : { [kind]: rule },
          own: given(kind, own),
          defaults: given(kind, byDefault),
        }),
      ).toMatchObject({ sends: false, decidedBy: "personal" });
    },
  );

  it.each(
    SEND_RULES.flatMap((side) =>
      SEND_RULES.flatMap((conversations) =>
        ANSWERS.map((own) => ({ side, conversations, own })),
      ),
    ),
  )(
    "sends the rest of a conversation, rule $side, only with the conversation, rule $conversations, own choice $own",
    ({ side, conversations, own }) => {
      const question = {
        isPersonal: false,
        rules: { side, conversations },
        own: { side: true, ...given("conversations", own) },
        defaults: {},
      };
      const main = resolveSend({ ...question, kind: "conversations" });
      const rest = resolveSend({ ...question, kind: "side" });

      expect(rest.sends).toBe(main.sends && side !== "never");
      expect(rest.decidedBy === "needs").toBe(!main.sends);
    },
  );

  it("says what decided", () => {
    const question = {
      kind: "side",
      isPersonal: false,
      rules: {},
      own: {},
      defaults: {},
    } as const;

    expect(resolveSend({ ...question, kind: "documents" }).decidedBy).toBe(
      "rule",
    );
    expect(resolveSend(question).decidedBy).toBe("default");
    expect(resolveSend({ ...question, own: { side: false } }).decidedBy).toBe(
      "own",
    );
  });
});

describe("sendRuleOf", () => {
  it("reads a required load as the member's choice", () => {
    expect(sendRuleOf("load", { load: "required" })).toBe("choice");
    expect(sendRuleOf("load", { load: "never" })).toBe("never");
  });
});
