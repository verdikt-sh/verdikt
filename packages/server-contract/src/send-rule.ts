export const SEND_KINDS = [
  "documents",
  "costs",
  "conversations",
  "side",
  "usage",
  "frictions",
  "load",
] as const;

export type SendKind = (typeof SEND_KINDS)[number];

export const SEND_RULES = ["required", "choice", "never"] as const;

export type SendRule = (typeof SEND_RULES)[number];

export type SendRules = Partial<Readonly<Record<SendKind, SendRule>>>;

export type SendChoices = Partial<Readonly<Record<SendKind, boolean>>>;

export const SEND_RULE_DEFAULTS = {
  documents: "required",
  costs: "required",
  conversations: "required",
  side: "choice",
  usage: "required",
  frictions: "required",
  load: "choice",
} as const satisfies Record<SendKind, SendRule>;

export const SEND_CHOICE_DEFAULTS = {
  documents: true,
  costs: true,
  conversations: true,
  side: false,
  usage: true,
  frictions: true,
  load: false,
} as const satisfies Record<SendKind, boolean>;

export type SendDecider = "personal" | "rule" | "own" | "default" | "needs";

export interface SendAnswer {
  sends: boolean;
  rule: SendRule;
  decidedBy: SendDecider;
}

export interface SendQuestion {
  kind: SendKind;
  isPersonal: boolean;
  rules: SendRules;
  own: SendChoices;
  defaults: SendChoices;
}

export function canRequire(kind: SendKind): boolean {
  return kind !== "load";
}

export function sendRuleOf(kind: SendKind, rules: SendRules): SendRule {
  const rule = rules[kind] ?? SEND_RULE_DEFAULTS[kind];
  return rule === "required" && !canRequire(kind) ? "choice" : rule;
}

function answerAlone({
  kind,
  isPersonal,
  rules,
  own,
  defaults,
}: SendQuestion): SendAnswer {
  const rule = sendRuleOf(kind, rules);
  if (isPersonal) {
    return { sends: false, rule, decidedBy: "personal" };
  }
  if (rule !== "choice") {
    return { sends: rule === "required", rule, decidedBy: "rule" };
  }
  const chosen = own[kind] ?? null;
  return chosen === null
    ? {
        sends: defaults[kind] ?? SEND_CHOICE_DEFAULTS[kind],
        rule,
        decidedBy: "default",
      }
    : { sends: chosen, rule, decidedBy: "own" };
}

export function resolveSend(question: SendQuestion): SendAnswer {
  const answer = answerAlone(question);
  if (
    question.kind !== "side" ||
    question.isPersonal ||
    answerAlone({ ...question, kind: "conversations" }).sends
  ) {
    return answer;
  }
  return { ...answer, sends: false, decidedBy: "needs" };
}
