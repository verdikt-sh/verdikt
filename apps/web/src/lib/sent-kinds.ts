import type {
  DeviceStorageChoices,
  OrganisationSendRules,
  ScopeSettings,
  SendKind,
  SendRule,
} from "@repo/sdk";
import {
  resolveSend,
  type SendChoices,
  sendRuleOf,
  type SendRules,
} from "@repo/sdk/send-rule";

export type SentKind = { kind: SendKind; name: string; detail: string };

type KindRule = Pick<OrganisationSendRules["rules"][number], "kind" | "rule">;

export type SentLine = { name: string; detail: string; when: string };

const DEFAULT_SCOPE = "default";

export const ALWAYS_SENT = {
  name: "Tasks, comments and labels",
  detail:
    "The shared board is made of them. Their activity goes too, and a private copy of your automations.",
};

export const COMMENTS_STILL_GO =
  "Comments still go, with the passage they quote.";

export const SENT_KINDS: readonly SentKind[] = [
  {
    kind: "documents",
    name: "Documents",
    detail: "Every member can read them.",
  },
  { kind: "costs", name: "Costs", detail: "Admins see everyone's." },
  {
    kind: "conversations",
    name: "Conversations",
    detail: "Only their author can read them.",
  },
  {
    kind: "side",
    name: "The rest of a conversation",
    detail:
      "Subagents, large results and Grok's session. Needed to continue it from the server. Can hold code.",
  },
  {
    kind: "usage",
    name: "Skill and flow uses",
    detail: "Admins see everyone's. Personal skills are never named.",
  },
  { kind: "frictions", name: "Frictions", detail: "Admins see everyone's." },
  {
    kind: "load",
    name: "Load of the computer",
    detail: "Admins see everyone's.",
  },
];

export const CONVERSATION_KINDS: ReadonlySet<SendKind> = new Set([
  "conversations",
  "side",
]);

export const SEND_RULE_LABELS: Record<SendRule, string> = {
  required: "Required",
  choice: "Member decides",
  never: "Not accepted",
};

export function sentKindName(kind: string): string {
  return SENT_KINDS.find((sent) => sent.kind === kind)?.name ?? kind;
}

function rulesIn(rules: readonly KindRule[]): SendRules {
  return Object.fromEntries(rules.map(({ kind, rule }) => [kind, rule]));
}

export function ruleOf(rules: readonly KindRule[], kind: SendKind): SendRule {
  return sendRuleOf(kind, rulesIn(rules));
}

export function choicesIn({
  chosenSend,
}: Pick<ScopeSettings, "chosenSend">): SendChoices {
  return Object.fromEntries(chosenSend.map(({ kind, sends }) => [kind, sends]));
}

export function kindsSentTo(
  choices: DeviceStorageChoices | null,
  {
    orgId,
    copiesConversations,
  }: { orgId: string; copiesConversations: boolean | null },
): ReadonlySet<SendKind> | null {
  const sends = choices?.scopes.find(({ scope }) => scope === orgId)?.sends;
  if (
    sends === undefined ||
    copiesConversations === null ||
    sends.some(({ decidedBy }) => decidedBy === "unreadable")
  ) {
    return null;
  }
  return new Set(
    sends
      .filter(
        (answer) =>
          answer.sends &&
          (copiesConversations || !CONVERSATION_KINDS.has(answer.kind)),
      )
      .map(({ kind }) => kind),
  );
}

export function sentLines({
  rules,
  choices,
  leavesOut,
}: {
  rules: readonly KindRule[] | null;
  choices: DeviceStorageChoices | null;
  leavesOut: ReadonlySet<SendKind>;
}): SentLine[] {
  const mine = choices?.scopes.find(({ scope }) => scope === DEFAULT_SCOPE);
  const answered = SENT_KINDS.map(({ kind, name, detail }) => ({
    name,
    detail,
    ...resolveSend({
      kind,
      isPersonal: false,
      rules: rulesIn(rules ?? []),
      own: {},
      defaults: mine === undefined ? {} : choicesIn(mine),
    }),
    isLeftOut: leavesOut.has(kind),
  }));
  return [
    { ...ALWAYS_SENT, when: "Always" },
    ...answered
      .filter(({ isLeftOut, rule }) => !isLeftOut && rule !== "never")
      .map(({ name, detail, rule, sends }) => ({
        name,
        detail,
        when:
          rule === "required"
            ? "Always"
            : `Your choice, ${sends ? "on" : "off"}`,
      })),
  ];
}
