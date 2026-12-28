import type { AgentEvent } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import {
  SkillCallDomainService,
  type SkillCallReport,
  type StepPrompt,
} from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import type {
  SkillCall,
  SkillCallFacts,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Report {
  event: AgentEvent;
  promptId: string | null;
  skillCall: SkillCallFacts | null;
}

interface History {
  isStep: boolean;
  reports: Report[];
}

const PROMPTS = ["prompt-1", "prompt-2"];
const MAX_REPORTS = 10;

const LAWS: Law[] = [
  {
    id: "names-the-skill-called",
    statement:
      "a skill is called by a skill's slash command expanded in a prompt or by the agent about to use its Skill tool, under the name it was called with, and by nothing else",
    authority:
      'session GLOSSARY "Skill call"; skill-call.domain-service.spec "calls no skill on $kind" and "keeps the name a plugin skill was called with"',
  },
  {
    id: "names-who-called-it",
    statement:
      "the caller is the agent for its Skill tool, the flow for the step's own prompt, the person for any other prompt",
    authority:
      'skill-use GLOSSARY "Caller": "a person who typed it, the flow whose step prompt named it, or the agent that called it on its own"',
  },
  {
    id: "the-step-prompt-is-the-first",
    statement:
      "the step's prompt is the first one a step's claude hears of, by its submit or its expansion, and never another",
    authority:
      'skill-call.domain-service.spec "is the first prompt submitted to a step\'s claude, and only that one" and "is consumed by the step\'s skill when its submit was not heard"',
  },
];

const NO_FACTS: SkillCallFacts = {
  expansionType: null,
  commandName: null,
  commandSource: null,
  toolSkill: null,
};

const TYPED: SkillCallFacts = {
  ...NO_FACTS,
  expansionType: "slash_command",
  commandName: "review",
  commandSource: "projectSettings",
};

const SHAPES: { facts: SkillCallFacts | null; typed: string | null }[] = [
  { facts: null, typed: null },
  { facts: NO_FACTS, typed: null },
  { facts: TYPED, typed: "review" },
  {
    facts: { ...TYPED, commandName: "zp:okapi", commandSource: "plugin" },
    typed: "zp:okapi",
  },
  { facts: { ...TYPED, commandSource: null }, typed: "review" },
  { facts: { ...TYPED, commandSource: "builtin" }, typed: null },
  { facts: { ...TYPED, expansionType: "mcp_prompt" }, typed: null },
  { facts: { ...TYPED, expansionType: null }, typed: null },
  { facts: { ...TYPED, commandName: "" }, typed: null },
  { facts: { ...TYPED, commandName: null }, typed: null },
  { facts: { ...NO_FACTS, toolSkill: "zebra-note" }, typed: null },
  { facts: { ...NO_FACTS, toolSkill: "" }, typed: null },
  { facts: { ...TYPED, toolSkill: "zebra-note" }, typed: "review" },
];

const EVENTS = [
  "prompt-submitted",
  "prompt-expanded",
  "tool-started",
  "tool-ended",
  "reply-ended",
] as const;

function isPrompt({ event }: Report): boolean {
  return event === "prompt-submitted" || event === "prompt-expanded";
}

function skillOf({ event, skillCall }: Report): string | null {
  if (event === "tool-started") return skillCall?.toolSkill || null;
  if (event !== "prompt-expanded") return null;
  const shape = SHAPES.find(
    ({ facts }) => JSON.stringify(facts) === JSON.stringify(skillCall),
  );
  return shape?.typed ?? null;
}

function simulate({ isStep, reports }: History): {
  observations: Observation[];
  states: string[];
  model: { isStep: boolean; first: string | null };
} {
  const states: string[] = [];
  const observations: Observation[] = [];
  const first = reports.findIndex((report) => isPrompt(report));
  const stepPrompt = isStep ? (reports[first]?.promptId ?? null) : null;
  for (const [index, report] of reports.entries()) {
    const skill = skillOf(report);
    observations.push({ checkpoint: "skill", value: skill });
    if (skill !== null) {
      const isOfStep = stepPrompt !== null && report.promptId === stepPrompt;
      const person = isOfStep ? "flow" : "person";
      const caller = report.event === "tool-started" ? "agent" : person;
      states.push(caller);
      if (isOfStep && index === first) states.push("submit not heard");
      observations.push({ checkpoint: "caller", value: caller });
    }
    const isHeard = first !== -1 && index >= first;
    observations.push({
      checkpoint: "step prompt",
      value: {
        pending: isStep && !isHeard,
        promptId: isHeard ? stepPrompt : null,
      },
    });
  }
  return { observations, states, model: { isStep, first: stepPrompt } };
}

interface Rule {
  callOf: (report: SkillCallReport) => SkillCall | null;
  stepPromptAfter: (report: Omit<SkillCallReport, "skillCall">) => StepPrompt;
}

function driverWith(rule: Rule): Driver<History> {
  return ({ isStep, reports }, observe) => {
    let step: StepPrompt = { pending: isStep, promptId: null };
    for (const report of reports) {
      const call = rule.callOf({ ...report, step });
      observe("skill", call?.skill ?? null);
      if (call !== null) observe("caller", call.caller);
      step = rule.stepPromptAfter({
        event: report.event,
        promptId: report.promptId,
        step,
      });
      observe("step prompt", step);
    }
  };
}

const service = new SkillCallDomainService();
const RULE: Rule = {
  callOf: (report) => service.callOf(report),
  stepPromptAfter: (report) => service.stepPromptAfter(report),
};

const report: fc.Arbitrary<Report> = fc.record({
  event: fc.oneof(
    fc.constantFrom(...EVENTS),
    fc.constant("prompt-expanded" as const),
  ),
  promptId: fc.constantFrom(...PROMPTS),
  skillCall: fc.constantFrom(...SHAPES.map(({ facts }) => facts)),
});

const EVERY_REPORT = EVENTS.flatMap((event) =>
  SHAPES.flatMap(({ facts }) =>
    PROMPTS.map((promptId) => ({ event, promptId, skillCall: facts })),
  ),
);

const SUBMIT_1: Report = {
  event: "prompt-submitted",
  promptId: "prompt-1",
  skillCall: null,
};
const EXPAND_1: Report = {
  event: "prompt-expanded",
  promptId: "prompt-1",
  skillCall: TYPED,
};
const EXPAND_2: Report = { ...EXPAND_1, promptId: "prompt-2" };
const TOOL: Report = {
  event: "tool-started",
  promptId: "prompt-1",
  skillCall: { ...NO_FACTS, toolSkill: "zebra-note" },
};

const ORACLE: Oracle<History> = {
  name: "skill call",
  owns: [
    "packages/core/src/modules/session/domain/services/skill-call/skill-call.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "In a flow step every prompt report names its prompt: whose skill an expansion without a prompt is, no source says. Outside a step a report may name none.",
  checkpoints: {
    skill: "names-the-skill-called",
    caller: "names-who-called-it",
    "step prompt": "the-step-prompt-is-the-first",
  },
  histories: fc.record({
    isStep: fc.boolean(),
    reports: fc.array(report, { maxLength: MAX_REPORTS }),
  }),
  constructed: {
    "every kind of report outside a step": {
      isStep: false,
      reports: [
        ...EVERY_REPORT,
        ...EVERY_REPORT.map((one) => ({ ...one, promptId: null })),
      ],
    },
    "every kind of report in a step": { isStep: true, reports: EVERY_REPORT },
    "a step whose skill is heard, then one the person types": {
      isStep: true,
      reports: [TOOL, SUBMIT_1, EXPAND_1, TOOL, EXPAND_2, EXPAND_1],
    },
    "a step whose submit was not heard": {
      isStep: true,
      reports: [EXPAND_1, EXPAND_2],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(RULE),
  reach: {
    states: ["agent", "flow", "person", "submit not heard"],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a built-in command taken for a skill",
      laws: ["names-the-skill-called"],
      driver: driverWith({
        ...RULE,
        callOf: (one) =>
          RULE.callOf({
            ...one,
            skillCall:
              one.skillCall === null
                ? null
                : { ...one.skillCall, commandSource: null },
          }),
      }),
    },
    {
      name: "every skill typed in a step given to the flow",
      laws: ["names-who-called-it"],
      driver: driverWith({
        ...RULE,
        callOf: (one) => {
          const call = RULE.callOf(one);
          return call?.caller === "person" && one.step.promptId !== null
            ? { ...call, caller: "flow" }
            : call;
        },
      }),
    },
    {
      name: "a step prompt that follows the last one submitted",
      laws: ["the-step-prompt-is-the-first"],
      driver: driverWith({
        ...RULE,
        stepPromptAfter: ({ event, promptId, step }) =>
          event === "prompt-submitted" && step.promptId !== null
            ? { pending: false, promptId }
            : RULE.stepPromptAfter({ event, promptId, step }),
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, boolean, Report>(ORACLE, {
  starts: { "a step's session": true, "a session": false },
  actions: {
    "submit 1": SUBMIT_1,
    "submit 2": { ...SUBMIT_1, promptId: "prompt-2" },
    "expand 1": EXPAND_1,
    "expand 2": EXPAND_2,
    "expand a built-in": {
      ...EXPAND_1,
      skillCall: { ...TYPED, commandSource: "builtin" },
    },
    tool: TOOL,
    stop: { event: "reply-ended", promptId: null, skillCall: null },
  },
  history: ({ start, actions }) => ({ isStep: start, reports: [...actions] }),
  admissible: null,
  state: {
    model: (history) => simulate(history).model,
    observed: (trace) => trace.at(-1)?.value ?? "nothing yet",
  },
});
