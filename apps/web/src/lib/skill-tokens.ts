import type {
  FlowSummary,
  ListedSkillLevel,
  LocalCopy,
  Skill,
  SkillFolders,
} from "@repo/sdk";

import { isLocalDraft } from "~/lib/flow-launch-from";
import { matching } from "~/lib/name-matching";

export type FlowStart = "none" | "flow" | "looking" | "unread";

export type SkillToken = {
  sign: string;
  start: number;
  end: number;
  typed: string;
};

export type SkillCalling = { sign: string; folders: SkillFolders };

export type PromptEdit = { text: string; caret: number };

export type MenuFlow = Pick<
  FlowSummary,
  | "name"
  | "description"
  | "stepCount"
  | "launchable"
  | "local"
  | "deletedLocally"
>;

export type MenuRow =
  | {
      kind: "flow";
      call: string;
      name: string;
      description: string | null;
      stepCount: number;
      local: LocalCopy | null;
      deletedLocally: boolean;
    }
  | {
      kind: "skill";
      call: string;
      name: string;
      description: string | null;
      level: ListedSkillLevel;
    };

export type MenuSection = {
  of: "flow" | ListedSkillLevel;
  rows: { row: MenuRow; index: number }[];
};

export type KnownCalls = {
  anywhere: ReadonlyMap<string, string>;
  leading: ReadonlyMap<string, string>;
};

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "skill"; text: string; name: string }
  | { kind: "token"; text: string; name: string | null };

export const SKILL_PREFIX = "/";

const TOKEN_BEFORE_CARET = /(?:^|\s)(\S)(\S*)$/u;
const WORD_AFTER_CARET = /^\S*/u;
const WORD = /\S+/gu;
const LEADING_TOKEN = new RegExp(`^${SKILL_PREFIX}(\\S+)`, "u");

export function tokenAt(
  text: string,
  { caret, sign = SKILL_PREFIX }: { caret: number; sign?: string },
): SkillToken | null {
  const before = TOKEN_BEFORE_CARET.exec(text.slice(0, caret));
  const typedSign = before?.[1] ?? "";
  if (before === null || (typedSign !== SKILL_PREFIX && typedSign !== sign)) {
    return null;
  }
  const typed = before[2] ?? "";
  const after = WORD_AFTER_CARET.exec(text.slice(caret))?.[0] ?? "";
  return {
    sign: typedSign,
    start: caret - typed.length - typedSign.length,
    end: caret + after.length,
    typed,
  };
}

export function menuOf({
  flows,
  skills,
  token,
  sign = SKILL_PREFIX,
}: {
  flows: readonly MenuFlow[];
  skills: readonly Skill[];
  token: SkillToken | null;
  sign?: string;
}): MenuRow[] {
  if (token === null) {
    return [];
  }
  const launchable =
    token.start === 0 && token.sign === SKILL_PREFIX
      ? flows.filter((flow) => flow.launchable)
      : [];
  const flowCalls = new Set(
    launchable.map(({ name }) => `${SKILL_PREFIX}${name}`),
  );
  const offered = skills.filter(({ name }) => !flowCalls.has(`${sign}${name}`));
  const levels = new Set(offered.map((skill) => skill.level));
  return [
    ...matching(launchable, token.typed).map(
      ({ name, description, stepCount, local, deletedLocally }): MenuRow => ({
        kind: "flow",
        call: `${SKILL_PREFIX}${name}`,
        name,
        description,
        stepCount,
        local,
        deletedLocally,
      }),
    ),
    ...[...levels].flatMap((level) =>
      matching(
        offered.filter((skill) => skill.level === level),
        token.typed,
      ).map(({ name, description }): MenuRow => ({
        kind: "skill",
        call: `${sign}${name}`,
        name,
        description,
        level,
      })),
    ),
  ];
}

export function menuSectionsOf(rows: readonly MenuRow[]): MenuSection[] {
  const sections: MenuSection[] = [];
  for (const [index, row] of rows.entries()) {
    const of = row.kind === "flow" ? "flow" : row.level;
    const last = sections.at(-1);
    if (last?.of === of) {
      last.rows.push({ row, index });
    } else {
      sections.push({ of, rows: [{ row, index }] });
    }
  }
  return sections;
}

export function flowNamedIn<T extends Pick<FlowSummary, "name">>(
  prompt: string,
  flows: readonly T[],
): T | null {
  const name = LEADING_TOKEN.exec(prompt.trimStart())?.[1];
  return flows.find((flow) => flow.name === name) ?? null;
}

export function localDraftOf(
  prompt: string,
  flows: readonly Pick<FlowSummary, "name" | "local">[],
): string | null {
  const flow = flowNamedIn(prompt, flows);
  return flow !== null && isLocalDraft(flow) ? flow.name : null;
}

export function flowStartOf(
  prompt: string,
  flows: {
    flows: readonly Pick<FlowSummary, "name">[];
    listed: boolean;
    failed: boolean;
  },
): FlowStart {
  if (!mayStartAFlow(prompt, flows)) {
    return "none";
  }
  if (flows.listed) {
    return "flow";
  }
  return flows.failed ? "unread" : "looking";
}

export function mayStartAFlow(
  prompt: string,
  {
    flows,
    listed,
  }: { flows: readonly Pick<FlowSummary, "name">[]; listed: boolean },
): boolean {
  const name = LEADING_TOKEN.exec(prompt.trimStart())?.[1];
  return (
    name !== undefined && (!listed || flows.some((flow) => flow.name === name))
  );
}

export function callsOf({
  flows,
  skills,
  sign = SKILL_PREFIX,
}: {
  flows: readonly MenuFlow[];
  skills: readonly Skill[];
  sign?: string;
}): KnownCalls {
  const skillCalls = skills.map(({ name }): [string, string] => [
    `${sign}${name}`,
    name,
  ]);
  const flowCalls = flows
    .filter((flow) => flow.launchable)
    .map(({ name }): [string, string] => [`${SKILL_PREFIX}${name}`, name]);
  const anywhere = new Map([...skillCalls, ...flowCalls]);
  return {
    anywhere,
    leading: new Map([
      ...anywhere,
      ...skills.map(({ name }): [string, string] => [
        `${SKILL_PREFIX}${name}`,
        name,
      ]),
    ]),
  };
}

export function recalled(
  text: string,
  { skills, from, to }: { skills: readonly Skill[]; from: string; to: string },
): string {
  const calls = new Map(
    skills.map(({ name }) => [`${from}${name}`, `${to}${name}`]),
  );
  return text.replace(WORD, (word) => calls.get(word) ?? word);
}

export function segmentsOf(
  text: string,
  { calls, token }: { calls: KnownCalls; token: SkillToken | null },
): Segment[] {
  const segments: Segment[] = [];
  const first = text.search(/\S/u);
  let at = 0;
  for (const word of text.matchAll(WORD)) {
    const known = word.index === first ? calls.leading : calls.anywhere;
    const name = known.get(word[0]) ?? null;
    let segment: Segment | null = null;
    if (token?.start === word.index) {
      segment = { kind: "token", text: word[0], name };
    } else if (name !== null) {
      segment = { kind: "skill", text: word[0], name };
    }
    if (segment === null) {
      continue;
    }
    if (word.index > at) {
      segments.push({ kind: "text", text: text.slice(at, word.index) });
    }
    segments.push(segment);
    at = word.index + word[0].length;
  }
  if (text.length > at) {
    segments.push({ kind: "text", text: text.slice(at) });
  }
  return segments;
}

export function withSkill(
  text: string,
  { token, call }: { token: SkillToken; call: string },
): PromptEdit {
  const inserted = `${call} `;
  const rest = text.slice(token.end);
  return {
    text: `${text.slice(0, token.start)}${inserted}${rest.startsWith(" ") ? rest.slice(1) : rest}`,
    caret: token.start + inserted.length,
  };
}
