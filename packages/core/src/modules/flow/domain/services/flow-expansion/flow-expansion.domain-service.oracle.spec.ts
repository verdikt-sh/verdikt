import type { ExpandedLaunch } from "@repo/core/modules/flow/domain/flow/expanded-launch.types";
import { STEP_DONE_INSTRUCTION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowPermission,
  FlowSnapshot,
  SkillStep,
  SnapshotSkillStep,
  StepStart,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { PromptDataDomainService } from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import { SnapshotStepsDomainService } from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Setting = "flow" | "step";

type Word = string | null;

interface Touching {
  written: string;
  dropped: string;
  filled: (text: string) => string;
}

type Args = Touching | readonly Word[] | null;

interface Case {
  token: string;
  gap: string;
  text: string;
  around: string;
  args: Args;
  set: readonly Setting[];
  permissions: FlowPermission | null;
  isWaiting: boolean;
  isBroken: boolean;
}

interface History {
  cases: readonly Case[];
}

const ROUND_REFERENCE = "${{ loop.round }}";
const PLACEHOLDER = "$ARGUMENTS";
const FLOW_NAME = "ship";
const FIRST = "research";
const SECOND = "implement";
const TOOLBAR: FlowChoices = {
  model: "model of the toolbar",
  effort: "low",
  permissionMode: "accept-edits",
  fastMode: true,
};
const SKILLS = [FIRST, SECOND];
const ROUND = 2;
const MODELS = { flow: "model of the flow", step: "model of the step" };
const EFFORTS = { flow: "medium", step: "high" } as const;

const PERMISSIONS: readonly {
  asked: FlowPermission | null;
  given: SessionPermissionMode;
}[] = [
  { asked: null, given: "accept-edits" },
  { asked: "default", given: "own" },
  { asked: "ask", given: "ask" },
  { asked: "accept-edits", given: "accept-edits" },
  { asked: "auto", given: "auto" },
  { asked: "full-access", given: "full-access" },
];

const TEXTS = [
  "",
  "add X",
  "two\nlines",
  "price $& $1 $$ $ARGUMENTS",
  "bump ${{ inputs.version }} of ${{ steps.build.outputs.tag }}",
  "/ship again",
];

const EVERY_ARGS: Args[] = [
  null,
  {
    written: "a $ARGUMENTS$ARGUMENTS b",
    dropped: "a b",
    filled: (text) => `a ${text}${text} b`,
  },
  {
    written: "a$ARGUMENTS b",
    dropped: "a b",
    filled: (text) => `a${text} b`,
  },
  {
    written: "a $ARGUMENTS/b",
    dropped: "a /b",
    filled: (text) => `a ${text}/b`,
  },
  {
    written: "--scope=$ARGUMENTS --fast",
    dropped: "--scope= --fast",
    filled: (text) => `--scope=${text} --fast`,
  },
  {
    written: "scope $ARGUMENTS, then ($ARGUMENTS plan)",
    dropped: "scope, then (plan)",
    filled: (text) => `scope ${text}, then (${text} plan)`,
  },
  {
    written: "go $ARGUMENTS at ${{ loop.round }}",
    dropped: `go at ${String(ROUND)}`,
    filled: (text) => `go ${text} at ${String(ROUND)}`,
  },
  ["plan"],
  [null],
  [null, null],
  ["plan", null],
  [null, "plan"],
  ["plan", null, "then", "review"],
  ["plan", null, null, "review"],
  [null, "plan", null],
];

const EVERY_SETTING: (readonly Setting[])[] = [
  [],
  ["flow"],
  ["step"],
  ["flow", "step"],
];

const PLAIN: Case = {
  token: `/${FLOW_NAME}`,
  gap: " ",
  text: "add X",
  around: "",
  args: null,
  set: [],
  permissions: null,
  isWaiting: false,
  isBroken: false,
};

const EVERY_CASE: Case[] = [
  ...TEXTS.flatMap((text) =>
    EVERY_ARGS.flatMap((args) =>
      [" ", "\n", " \t "].map((gap) => ({ ...PLAIN, text, args, gap })),
    ),
  ),
  ...EVERY_SETTING.flatMap((set) =>
    PERMISSIONS.flatMap(({ asked }) =>
      [true, false].map((isWaiting) => ({
        ...PLAIN,
        set,
        permissions: asked,
        isWaiting,
      })),
    ),
  ),
  ...["/shipit", "ship", "/", "fix /ship", "//ship"].map((token) => ({
    ...PLAIN,
    token,
  })),
  ...TEXTS.map((text) => ({ ...PLAIN, text, around: " \n " })),
  { ...PLAIN, isBroken: true },
];

function promptOf({ around, token, gap, text }: Case): string {
  return `${around}${token}${text === "" ? "" : `${gap}${text}`}${around}`;
}

function textOf(args: Args, text: string): string {
  if (args === null) return text;
  if ("written" in args) {
    return text === "" ? args.dropped : args.filled(text);
  }
  return args
    .map((word) => word ?? text)
    .filter((word) => word !== "")
    .join(" ");
}

function startOf(
  step: SnapshotSkillStep,
  { seq, said }: { seq: number; said: string },
): StepStart {
  return {
    seq,
    title: null,
    prompt: said === "" ? `/${step.skill}` : `/${step.skill} ${said}`,
    agent: "claude",
    model: step.model,
    effort: step.effort,
    instruction: step.transition === "goes-on" ? STEP_DONE_INSTRUCTION : null,
    conversation: { kind: "new" },
    environment: {},
  };
}

function snapshotStep(
  input: Pick<
    SnapshotSkillStep,
    "skill" | "args" | "transition" | "model" | "effort"
  >,
): SnapshotSkillStep {
  return {
    kind: "skill",
    id: input.skill,
    session: "new",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    mcp: [],
    tools: [],
    agent: null,
    ...input,
  };
}

function writtenArgs(args: Args): string | null {
  if (args !== null && "written" in args) return args.written;
  return args === null
    ? null
    : args.map((word) => word ?? PLACEHOLDER).join(" ");
}

function launchable(tried: Case): boolean {
  return tried.token === `/${FLOW_NAME}` && !tried.isBroken;
}

function model({ cases }: History): Observation[] {
  return cases.flatMap((tried): Observation[] => {
    const { text, args, set, isWaiting, permissions } = tried;
    const prompt = promptOf(tried);
    if (!launchable(tried)) {
      return [{ checkpoint: "not a flow", value: { prompt, launch: null } }];
    }
    const ofFlow = {
      model: set.includes("flow") ? MODELS.flow : TOOLBAR.model,
      effort: set.includes("flow") ? EFFORTS.flow : TOOLBAR.effort,
    };
    const first = snapshotStep({
      skill: FIRST,
      args: writtenArgs(args),
      transition: isWaiting ? "waits" : "goes-on",
      ...(set.includes("step")
        ? { model: MODELS.step, effort: EFFORTS.step }
        : ofFlow),
    });
    const second = snapshotStep({
      skill: SECOND,
      args: null,
      transition: "waits",
      ...ofFlow,
    });
    const said = textOf(args, text);
    const permissionMode =
      PERMISSIONS.find(({ asked }) => asked === permissions)?.given ?? "ask";
    const snapshot: FlowSnapshot = {
      name: FLOW_NAME,
      argument: text,
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: [first, second],
      launch: {
        agent: null,
        model: TOOLBAR.model,
        effort: TOOLBAR.effort,
        serverCode: [],
        permissionMode,
        fastMode: true,
        permissionCap: null,
      },
      skills: SKILLS,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
    };
    return [
      {
        checkpoint: "launched",
        value: {
          prompt,
          snapshot,
          argument: text,
          title: text === "" ? `/${FLOW_NAME}` : text,
          permissionMode,
          name: FLOW_NAME,
          refused: null,
        },
      },
      {
        checkpoint: "started",
        value: [
          startOf(first, { seq: 0, said: saidAt(tried, 0) }),
          startOf(first, { seq: 3, said }),
          startOf(second, { seq: 4, said: text }),
          startOf(second, { seq: 5, said }),
        ],
      },
    ];
  });
}

function saidAt({ args, text }: Case, round: number): string {
  if (args === null || !("written" in args)) return textOf(args, text);
  if (!args.written.includes(ROUND_REFERENCE)) return textOf(args, text);
  return text === ""
    ? `go at ${String(round)}`
    : `go ${text} at ${String(round)}`;
}

function stepOf(input: Partial<SkillStep>): SkillStep {
  return {
    kind: "skill",
    skill: SECOND,
    args: null,
    transition: "waits",
    model: null,
    effort: null,
    id: null,
    session: "new",
    notify: null,
    confirm: false,
    mcp: [],
    tools: [],
    agent: null,
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    outputs: null,
    place: null,
    route: null,
    ...input,
  };
}

function flowsOf(tried: Case): Flow[] {
  const { args, set, permissions, isWaiting, isBroken } = tried;
  const hasFlow = set.includes("flow");
  const hasStep = set.includes("step");
  const flow: Flow = {
    ref: { level: "personal", repoPath: null, name: FLOW_NAME },
    file: `${FLOW_NAME}.yaml`,
    definition: {
      version: 1,
      labels: [],
      title: null,
      description: null,
      inputs: [],
      keep: null,
      onCheckout: false,
      trustTools: null,
      places: { steps: null, ids: [], references: [] },
      requires: [],
      model: hasFlow ? MODELS.flow : null,
      effort: hasFlow ? EFFORTS.flow : null,
      permissions,
      steps: [
        stepOf({
          skill: FIRST,
          args: writtenArgs(args),
          transition: isWaiting ? "waits" : "goes-on",
          model: hasStep ? MODELS.step : null,
          effort: hasStep ? EFFORTS.step : null,
        }),
        stepOf({}),
      ],
    },
    problem: isBroken
      ? {
          reason: "Step 1 calls /research, a skill this repo does not have.",
          cause: null,
          place: null,
          step: 0,
          files: null,
        }
      : null,
    draft: false,
  };
  const other = { ...flow, ref: { ...flow.ref, name: "other" } };
  return [other, flow];
}

type Expands = (tried: Case) => ExpandedLaunch | null;

const references = new FlowReferenceDomainService();
const agents = new StepAgentDomainService();
const variants = new VariantStepDomainService();
const frozen = new FrozenStepDomainService();
const workflows = new WorkflowStepDomainService(agents, frozen);
const service = new FlowExpansionDomainService(
  new FlowInputDomainService(),
  references,
  new SnapshotStepsDomainService(
    new StepIdDomainService(),
    variants,
    new FlowJoinDomainService(),
    new SubFlowDomainService(references),
    frozen,
    workflows,
    new ToolStepDomainService(
      new FlowReferenceDomainService(),
      new FrozenStepDomainService(),
    ),
  ),
  new ItemOverrideDomainService(references, variants, agents),
  agents,
  workflows,
  new ToolStepDomainService(
    new FlowReferenceDomainService(),
    new FrozenStepDomainService(),
  ),
  new PromptDataDomainService(new FlowReferenceDomainService()),
);

function expandedWith(tried: Case, flows: Flow[]): ExpandedLaunch | null {
  return service.expanded({
    prompt: promptOf(tried),
    flows,
    choices: TOOLBAR,
    scripts: new Map(),
    servers: new Map(),
    tools: [],
    subFlows: new Map(),
    filled: null,
    skills: SKILLS,
  });
}

function later(
  snapshot: FlowSnapshot,
  { index, seq, args }: { index: number; seq: number; args: string | null },
): StepStart {
  return service.startOf(snapshot, {
    index,
    seq,
    args,
    round: ROUND,
    outputs: {},
    masked: false,
    item: null,
    variants: {},
    sessionBefore: null,
  });
}

function driverWith(expands: Expands): Driver<History> {
  return ({ cases }, observe) => {
    for (const tried of cases) {
      const prompt = promptOf(tried);
      const launch = expands(tried);
      if (launch === null) {
        observe("not a flow", { prompt, launch });
        continue;
      }
      observe("launched", {
        prompt,
        snapshot: launch.flow,
        argument: launch.argument,
        title: launch.title,
        permissionMode: launch.permissionMode,
        name: launch.ref.name,
        refused: launch.refused,
      });
      observe("started", [
        service.firstStart(launch.flow),
        later(launch.flow, { index: 0, seq: 3, args: null }),
        later(launch.flow, { index: 1, seq: 4, args: null }),
        later(launch.flow, { index: 1, seq: 5, args: writtenArgs(tried.args) }),
      ]);
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "flow expansion",
  owns: [
    "packages/core/src/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service.ts",
  ],
  laws: [
    {
      id: "only-a-launchable-flow-expands",
      statement:
        "a prompt expands only when it starts with the token of a flow with no problem",
      authority:
        'ADR-0164: "The file\'s name is the flow\'s name and its token, `/<name>`"; flow-expansion.spec "expands nothing for a prompt that is not a known flow token", "expands nothing for a flow that cannot be launched"',
    },
    {
      id: "settings-resolve-step-then-flow-then-toolbar",
      statement:
        "a step's model and effort win over the flow's, which win over the toolbar's, the flow's permissions win over the toolbar's, and the snapshot freezes them with each step's args as written",
      authority:
        'ADR-0164: "Settings resolve step, then flow, then toolbar", "`default` means the session\'s own mode"; ADR-0178: "The flow snapshot holds each step\'s args as written"',
    },
    {
      id: "arguments-stand-for-the-text",
      statement:
        "a step starts with its skill and the text of the flow, or its args, those of the file or those it is played again with, with each `$ARGUMENTS` replaced by that text as written, a reference it holds left alone, or dropped with the spaces around it but one between two words",
      authority:
        'ADR-0178: "A step without `args` starts with `/<skill> <text of the flow>`", "With no text of the flow, each `$ARGUMENTS` is dropped with the spaces around it, one space kept between two words", "The text of the flow is inserted as written, never read as a replacement pattern"; ADR-0207: "Step args reach these values through `${{ inputs.<name> }}`"; ADR-0216: "The user may change the step args of a skill step for that play"',
    },
  ],
  limits:
    "A `$ARGUMENTS` followed by a letter is a question. Beside a quote or a line end is the spec's, as are the inputs, the outputs, the items and the workflow steps; the one reference played here is the round.",
  checkpoints: {
    "not a flow": "only-a-launchable-flow-expands",
    launched: "settings-resolve-step-then-flow-then-toolbar",
    started: "arguments-stand-for-the-text",
  },
  histories: fc.record({
    cases: fc.array(
      fc.record({
        token: fc.constant(PLAIN.token),
        gap: fc.constantFrom(" ", "\n", "  "),
        text: fc.string({ maxLength: 20 }).map((text) => text.trim()),
        around: fc.constantFrom("", " "),
        args: fc.constantFrom(...EVERY_ARGS),
        set: fc.constantFrom(...EVERY_SETTING),
        permissions: fc.constantFrom(...PERMISSIONS.map(({ asked }) => asked)),
        isWaiting: fc.boolean(),
        isBroken: fc.boolean(),
      }),
      { minLength: 1, maxLength: 3 },
    ),
  }),
  constructed: { "every chosen prompt": { cases: EVERY_CASE } },
  model,
  driver: driverWith((tried) => expandedWith(tried, flowsOf(tried))),
  reach: {
    states: ["launched", "not a flow", "with no text", "with args"],
    classify: ({ cases }) =>
      cases.flatMap((tried) => [
        launchable(tried) ? "launched" : "not a flow",
        ...(tried.text === "" ? ["with no text"] : []),
        ...(tried.args === null ? [] : ["with args"]),
      ]),
  },
  calibrations: [
    {
      name: "a flow launched with its problem",
      laws: ["only-a-launchable-flow-expands"],
      driver: driverWith((tried) =>
        expandedWith(
          tried,
          flowsOf(tried).map((flow) => ({ ...flow, problem: null })),
        ),
      ),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Case>(ORACLE, {
  starts: { "no prompt": null },
  actions: Object.fromEntries(
    EVERY_CASE.map((tried) => [JSON.stringify(tried), tried]),
  ),
  history: ({ actions }) => ({ cases: actions }),
  admissible: ({ actions }) => actions.length <= 1,
  state: null,
});
