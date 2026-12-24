import type {
  AskStep,
  DefinedRoute,
  FlowDefinition,
  Flow,
  FlowFile,
  FlowLevel,
  FlowProblem,
  RouteTarget,
  ScriptPresence,
  ScriptStep,
  SkillStep,
  Step,
  StepRoute,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { ForkNestingDomainService } from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { NO_MCP_SERVERS } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.catalog";
import type {
  McpDeclarations,
  McpServer,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import type { AgentName } from "@repo/core/modules/session/session.service";
import { describe, expect, it } from "vitest";

const REPO = "/code/platform";

function definition(...skills: string[]): FlowDefinition {
  return {
    version: 1,
    description: null,
    title: null,
    model: null,
    effort: null,
    permissions: null,
    keep: null,
    onCheckout: false,
    inputs: [],
    requires: [],
    places: { steps: null, ids: [], references: [] },
    steps: skills.map((skill) => ({
      kind: "skill",
      notify: null,
      confirm: false,
      mcp: [],
      agent: null,
      foreach: null,
      keep: null,
      state: [],
      budget: null,
      workspace: "shared",
      id: null,
      skill,
      args: null,
      transition: "waits",
      model: null,
      effort: null,
      session: "new",
      outputs: null,
      place: null,
      route: null,
    })),
  };
}

function file(name: string, flow: FlowDefinition): FlowFile {
  return { name, file: `${name}.yaml`, definition: flow, problem: null };
}

function reason(text: string): FlowProblem {
  return { reason: text, cause: null, place: null, step: null, files: null };
}

function stepReason(text: string, step: number): FlowProblem {
  return { reason: text, cause: null, place: null, step, files: null };
}

function abSteps(foreach: string | null): Step[] {
  return [
    {
      kind: "flow",
      id: "try",
      flow: "final",
      argument: foreach === null ? null : "${{ item }}",
      foreach,
      place: null,
      route: null,
    },
    {
      kind: "choose",
      id: "pick",
      variants: "try",
      question: "Which one ships?",
      judge: null,
      decides: false,
      notify: null,
      place: null,
      route: null,
    },
  ];
}

const resolution = new FlowResolutionDomainService(
  new StepIdDomainService(),
  new FlowReferenceDomainService(),
  new FlowRouteDomainService(),
  new LocalCopyDomainService(
    new WorkflowStepDomainService(
      new StepAgentDomainService(),
      new FrozenStepDomainService(),
    ),
    new FlowReferenceDomainService(),
    new ItemOverrideDomainService(
      new FlowReferenceDomainService(),
      new VariantStepDomainService(),
      new StepAgentDomainService(),
    ),
  ),
  new SkillStepDomainService(new StepAgentDomainService()),
  new FlowJoinDomainService(),
  new ForkNestingDomainService(),
  new WorkflowStepDomainService(
    new StepAgentDomainService(),
    new FrozenStepDomainService(),
  ),
);

const NO_SCRIPTS: ReadonlyMap<string, ScriptPresence> = new Map();

function project(files: FlowFile[], skills: string[]) {
  return projectWith({ files, skills, scripts: NO_SCRIPTS });
}

function projectWith({
  files,
  skills,
  scripts,
}: {
  files: FlowFile[];
  skills: string[];
  scripts: ReadonlyMap<string, ScriptPresence>;
}) {
  return resolution.inFolder({
    level: "project",
    repoPath: REPO,
    files,
    skills,
    scripts,
    namespace: null,
    servers: NO_MCP_SERVERS,
  });
}

function runLine(line: number): ProblemPlace {
  return {
    line,
    column: null,
    excerpt: [{ number: line, text: "  - run: ./x", mark: null }],
  };
}

function workflowStep(agent: "codex" | null): Step {
  return {
    kind: "workflow",
    id: "deep",
    workflow: "ship-deep",
    args: null,
    agent,
    model: null,
    effort: null,
    foreach: null,
    place: runLine(3),
    route: null,
  };
}

function script(path: string, line: number): ScriptStep {
  return {
    kind: "script",
    notify: null,
    confirm: false,
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    id: null,
    path,
    timeoutMs: 600_000,
    place: runLine(line),
    outputs: null,
    route: null,
    secrets: [],
  };
}

function personal(files: FlowFile[], skills: string[]) {
  return resolution.inFolder({
    level: "personal",
    repoPath: null,
    files,
    skills,
    scripts: NO_SCRIPTS,
    namespace: null,
    servers: NO_MCP_SERVERS,
  });
}

function organisation(files: FlowFile[], skills: string[]) {
  return resolution.inFolder({
    level: "organisation",
    repoPath: null,
    files,
    skills,
    scripts: NO_SCRIPTS,
    namespace: "northwind",
    servers: NO_MCP_SERVERS,
  });
}

function summaryOf({ ref, draft, problem }: Flow) {
  return { name: ref.name, draft, launchable: problem === null };
}

function atBase({
  base,
  workingTree,
  changedScripts = new Map(),
  changedSkills = new Map(),
}: {
  base: { files: FlowFile[]; skills: string[] };
  workingTree: { files: FlowFile[]; skills: string[] };
  changedScripts?: ReadonlyMap<string, LocalFileChange>;
  changedSkills?: ReadonlyMap<string, readonly LocalFileChange[]>;
}) {
  const { flows, locals } = resolution.atBase({
    level: "project",
    repoPath: REPO,
    namespace: null,
    base: { ...base, scripts: NO_SCRIPTS, servers: NO_MCP_SERVERS },
    workingTree: {
      ...workingTree,
      scripts: NO_SCRIPTS,
      servers: NO_MCP_SERVERS,
    },
    changedScripts,
    changedSkills,
  });
  return {
    flows: flows.map(summaryOf),
    locals: [...locals.values()].map(({ flow, files }) => ({
      ...summaryOf(flow),
      files,
    })),
  };
}

function withArgs(argsOf: (string | null)[]): FlowDefinition {
  const flow = definition(...argsOf.map((_, index) => `s${String(index)}`));
  return {
    ...flow,
    inputs: [
      {
        name: "issue",
        types: ["url", "text"],
        required: true,
        default: null,
        label: null,
        description: null,
        options: [],
        many: false,
        min: null,
        max: null,
        suggest: null,
        strict: false,
        secret: false,
      },
    ],
    steps: flow.steps.map((step, index) =>
      step.kind === "skill"
        ? {
            ...step,
            args: argsOf[index] ?? null,
            outputs: [
              {
                key: "pr_url",
                type: "url",
                required: true,
                secret: false,
                refresh: null,
                show: true,
              },
            ],
          }
        : step,
    ),
  };
}

function listed(foreach: string | null, args: string | null): FlowDefinition {
  const flow = withArgs([null, args]);
  return {
    ...flow,
    steps: flow.steps.map((step, index) =>
      index === 1 && step.kind === "skill" ? { ...step, foreach } : step,
    ),
  };
}

const NEXT_LINE: ProblemPlace = runLine(9);

function routed(
  ...steps: {
    id: string;
    route?: DefinedRoute;
    outputs?: string[];
    session?: StepSession;
  }[]
): FlowDefinition {
  return {
    ...definition(),
    version: 2,
    steps: steps.map(
      ({ id, route = null, outputs = [], session = "new" }, index) => ({
        kind: "skill",
        notify: null,
        confirm: false,
        mcp: [],
        agent: null,
        foreach: null,
        keep: null,
        state: [],
        budget: null,
        workspace: "shared",
        id,
        skill: "plan",
        args: null,
        transition: "waits",
        model: null,
        effort: null,
        session,
        outputs:
          outputs.length === 0
            ? null
            : outputs.map((key) => ({
                key,
                type: "text",
                required: false,
                secret: false,
                refresh: null,
                show: true,
              })),
        place: runLine(index + 3),
        route,
      }),
    ),
  };
}

function to(id: string): RouteTarget {
  return id === "end" ? { kind: "end" } : { kind: "step", id };
}

function table(
  edges: Record<string, string>,
  { max = null, answer = null }: Partial<StepRoute> = {},
): DefinedRoute {
  return {
    answer,
    next: {
      kind: "table",
      edges: Object.entries(edges).map(([key, id]) => ({
        answer: key,
        to: to(id),
      })),
    },
    max,
    place: NEXT_LINE,
  };
}

function problemOf(flow: FlowDefinition): FlowProblem | null {
  return project([file("loop", flow)], ["plan"])[0]?.problem ?? null;
}

function skillAt(
  skill: string,
  { line, session }: { line: number; session: StepSession },
): SkillStep {
  return {
    kind: "skill",
    notify: null,
    confirm: false,
    mcp: [],
    agent: null,
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    id: null,
    skill,
    args: null,
    transition: "waits",
    model: null,
    effort: null,
    session,
    outputs: null,
    place: runLine(line),
    route: null,
  };
}

function asked({ line }: { line: number }): AskStep {
  return {
    kind: "ask",
    notify: null,
    id: "decide",
    question: "Which scope?",
    fields: [
      {
        name: "scope",
        type: "choice",
        label: null,
        required: true,
        options: ["api", "web"],
      },
    ],
    place: runLine(line),
    route: null,
  };
}

function withScript(steps: Step[]): FlowProblem | null {
  const [flow] = projectWith({
    files: [file("ship", { ...definition(), steps })],
    skills: ["plan", "review"],
    scripts: new Map([["scripts/check.sh", "file"]]),
  });
  return flow?.problem ?? null;
}

function readingAnswer(args: string): FlowProblem | null {
  return withScript([
    asked({ line: 2 }),
    { ...skillAt("plan", { line: 3, session: "new" }), args },
  ]);
}

function withServers(...mcp: string[][]): FlowDefinition {
  const flow = definition(...mcp.map((_, index) => `s${String(index)}`));
  return {
    ...flow,
    steps: flow.steps.map((step, index) =>
      step.kind === "skill" ? { ...step, mcp: mcp[index] ?? [] } : step,
    ),
  };
}

function serverProblemAt({
  level,
  steps,
  servers,
}: {
  level: FlowLevel;
  steps: string[][];
  servers: McpDeclarations;
}): FlowProblem | null {
  const [flow] = resolution.inFolder({
    level,
    repoPath: level === "project" ? REPO : null,
    files: [file("ship", withServers(...steps))],
    skills: steps.map((_, index) => `s${String(index)}`),
    scripts: NO_SCRIPTS,
    namespace: null,
    servers,
  });
  return flow?.problem ?? null;
}

function lanes(items: number): ScriptStep {
  return {
    ...script("scripts/check.sh", 3),
    id: "parts",
    foreach: Array.from({ length: items }, (_, at) => `p${String(at)}`).join(
      "\n",
    ),
    workspace: "own",
  };
}

function flowOf(
  steps: Step[],
): ReturnType<typeof projectWith>[number]["problem"] | null {
  return (
    projectWith({
      files: [file("ship", { ...definition(), steps })],
      skills: ["plan"],
      scripts: new Map([["scripts/check.sh", "file"]]),
    })[0]?.problem ?? null
  );
}

function withAgents(
  mcp: string[][],
  names: (AgentName | null)[],
): FlowDefinition {
  const flow = withServers(...mcp);
  return {
    ...flow,
    steps: flow.steps.map((step, index) =>
      step.kind === "skill" ? { ...step, agent: names[index] ?? null } : step,
    ),
  };
}

function problemWith(
  flow: FlowDefinition,
  servers: McpServer[],
): FlowProblem | null {
  return (
    resolution.inFolder({
      level: "project",
      repoPath: REPO,
      files: [file("ship", flow)],
      skills: ["s0", "s1", "s2"],
      scripts: NO_SCRIPTS,
      namespace: null,
      servers: { servers, problem: null },
    })[0]?.problem ?? null
  );
}

describe("FlowResolutionDomainService", () => {
  it("lists the project and the personal flows by name, each launchable when every skill it calls is found", () => {
    const skills = ["research", "implement", "review"];
    const flows = resolution.offered([
      project([file("ship", definition("research", "implement"))], skills),
      personal([file("audit", definition("review"))], skills),
    ]);

    expect(flows).toEqual([
      {
        ref: { level: "personal", repoPath: null, name: "audit" },
        file: "audit.yaml",
        definition: definition("review"),
        problem: null,
        draft: false,
      },
      {
        ref: { level: "project", repoPath: REPO, name: "ship" },
        file: "ship.yaml",
        definition: definition("research", "implement"),
        problem: null,
        draft: false,
      },
    ]);
  });

  it("keeps the personal flow when a project flow has the same name", () => {
    const skills = ["research", "implement"];
    const flows = resolution.offered([
      project([file("ship", definition("research"))], skills),
      personal([file("ship", definition("implement"))], skills),
    ]);

    expect(flows.map((flow) => flow.ref)).toEqual([
      { level: "personal", repoPath: null, name: "ship" },
    ]);
    expect(flows[0]?.definition).toEqual(definition("implement"));
  });

  it("makes a flow that calls a skill this repo does not have not launchable, with its reason", () => {
    const [flow] = personal(
      [file("ship", definition("research", "deploy"))],
      ["research"],
    );

    expect(flow?.problem).toEqual(
      stepReason("Step 2 calls /deploy, a skill this repo does not have.", 1),
    );
  });

  it("makes a flow with a step of an unknown type not launchable, still listed with its reason", () => {
    const [flow] = project(
      [
        file("ship", {
          ...definition("research"),
          steps: [
            ...definition("research").steps,
            { kind: "unknown", type: "bash", place: null },
          ],
        }),
      ],
      ["research"],
    );

    expect(flow?.ref.name).toBe("ship");
    expect(flow?.problem).toEqual(
      stepReason('Step 2 has an unknown type, "bash".', 1),
    );
  });

  it("launches a flow whose run: step names a regular file", () => {
    const steps = [...definition("plan").steps, script("scripts/check.sh", 3)];
    const [flow] = projectWith({
      files: [file("ship", { ...definition(), steps })],
      skills: ["plan"],
      scripts: new Map([["scripts/check.sh", "file"]]),
    });

    expect(flow?.problem).toBeNull();
  });

  it("refuses a run: step whose script is a link, missing, not a regular file or unknown, at its run: line", () => {
    const cases: [ScriptPresence | null, string][] = [
      [
        "link",
        "Step 2 runs ./scripts/check.sh, a symbolic link; a run: step runs a regular file.",
      ],
      ["missing", "Step 2 runs ./scripts/check.sh, which does not exist."],
      ["other", "Step 2 runs ./scripts/check.sh, which is not a regular file."],
      [null, "Step 2 runs ./scripts/check.sh, which does not exist."],
    ];

    for (const [presence, expected] of cases) {
      const steps = [
        ...definition("plan").steps,
        script("scripts/check.sh", 3),
      ];
      const [flow] = projectWith({
        files: [file("ship", { ...definition(), steps })],
        skills: ["plan"],
        scripts: new Map(
          presence === null ? [] : [["scripts/check.sh", presence]],
        ),
      });

      expect(flow?.problem).toEqual({
        reason: expected,
        cause: null,
        place: runLine(3),
        step: 1,
        files: null,
      });
    }
  });

  it("refuses an own step whose literal list keeps more than 6 lane worktrees, and one no later step joins, at the step's line", () => {
    const choose = {
      kind: "choose" as const,
      id: null,
      variants: "parts",
      question: "Which one?",
      judge: null,
      decides: false,
      notify: null,
      place: null,
      route: null,
    };

    expect(flowOf([lanes(6), choose])).toBeNull();
    expect(flowOf([lanes(7), choose])).toEqual({
      reason:
        "Step 1 keeps 7 lane worktrees at once, and a flow keeps at most 6: list fewer items or use workspace: shared.",
      cause: null,
      place: runLine(3),
      step: 0,
      files: null,
    });
    expect(flowOf([lanes(2)])?.reason).toBe(
      "Step 1 has workspace: own, but no later step joins its lanes: add a merge: all step after it, or a choose: step that names it.",
    );
  });

  it("refuses a workflow: step on Codex or with its .js missing, and lets a later step read its result", () => {
    const reads = definition("review").steps.map((step) =>
      step.kind === "skill"
        ? { ...step, args: "${{ steps.deep.outputs.result }}" }
        : step,
    );
    const cases: [Step, ScriptPresence | null, string | null][] = [
      [workflowStep(null), "file", null],
      [
        workflowStep("codex"),
        "file",
        "Step 2 runs the workflow ship-deep, but Codex can't run a workflow; only Claude does. Use a sub-flow (flow:), whose steps each pick their agent.",
      ],
      [
        workflowStep(null),
        null,
        "Step 2 runs the workflow ship-deep, but .verdikt/flows/ship-deep.js is missing.",
      ],
    ];

    for (const [step, presence, expected] of cases) {
      const steps = [...definition("plan").steps, step, ...reads];
      const [flow] = projectWith({
        files: [file("ship", { ...definition(), steps })],
        skills: ["plan", "review"],
        scripts: new Map(
          presence === null ? [] : [[".verdikt/flows/ship-deep.js", presence]],
        ),
      });

      expect(flow?.problem?.reason ?? null).toBe(expected);
    }
  });

  it("lets a flow start with a run: step", () => {
    const steps = [script("scripts/check.sh", 2), ...definition("plan").steps];
    const [flow] = projectWith({
      files: [file("ship", { ...definition(), steps })],
      skills: ["plan"],
      scripts: new Map([["scripts/check.sh", "file"]]),
    });

    expect(flow?.problem).toBeNull();
  });

  it("makes a flow where two steps have the same id not launchable, naming the later step", () => {
    const steps = definition("research", "implement", "review").steps.map(
      (step, index) =>
        step.kind === "skill" && index !== 1 ? { ...step, id: "check" } : step,
    );

    const [flow] = project(
      [file("ship", { ...definition(), steps })],
      ["research", "implement", "review"],
    );

    expect(flow?.problem).toEqual(
      stepReason('Step 3 has the id "check" of step 1.', 2),
    );
  });

  it("lets a step read any output of a flow: step, named after the flow it runs, which declares none", () => {
    const [skill] = definition("s1").steps;
    const steps: Step[] = [
      {
        kind: "flow",
        id: null,
        flow: "acme:final",
        argument: null,
        foreach: null,
        place: null,
        route: null,
      },
      ...(skill?.kind === "skill"
        ? [{ ...skill, args: "${{ steps.final.outputs.tag }}" }]
        : []),
    ];

    const [flow] = project([file("ship", { ...definition(), steps })], ["s1"]);

    expect(flow?.problem).toBeNull();
  });

  it("lets a choose: step rank the items of a flow: step, its variants, and not those of a flow: step without foreach:", () => {
    const [compare, single] = project(
      [
        file("compare", { ...definition(), steps: abSteps("careful\nterse") }),
        file("single", { ...definition(), steps: abSteps(null) }),
      ],
      [],
    );

    expect(compare?.problem).toBeNull();
    expect(single?.problem?.reason).toBe(
      "Step 2 chooses among the variants of try, but that step has no foreach:, so it makes no variants.",
    );
  });

  it("makes a flow whose args read an unknown input, an unknown or later step, or an undeclared output not launchable, naming the step", () => {
    const flows = project(
      [
        file(
          "fine",
          withArgs([
            "${{ inputs.issue }} as ${{ inputs.issue.type }}",
            "review ${{ steps.s0.outputs.pr_url }} round ${{ loop.round }}",
          ]),
        ),
        file("input", withArgs(["${{ inputs.goal }}"])),
        file("unknown", withArgs([null, "${{ steps.ship.outputs.pr_url }}"])),
        file("later", withArgs(["${{ steps.s1.outputs.pr_url }}", null])),
        file("itself", withArgs(["${{ steps.s0.outputs.pr_url }}"])),
        file("output", withArgs([null, "${{ steps.s0.outputs.url }}"])),
        file("form", withArgs(["${{ env.HOME }}"])),
      ],
      ["s0", "s1"],
    );

    expect(
      Object.fromEntries(flows.map(({ ref, problem }) => [ref.name, problem])),
    ).toEqual({
      fine: null,
      input: stepReason(
        'Step 1 reads ${{ inputs.goal }}, but the flow has no input "goal".',
        0,
      ),
      unknown: stepReason(
        'Step 2 reads ${{ steps.ship.outputs.pr_url }}, but the flow has no step "ship".',
        1,
      ),
      later: stepReason(
        'Step 1 reads ${{ steps.s1.outputs.pr_url }}, but step "s1" runs after this one.',
        0,
      ),
      itself: stepReason(
        'Step 1 reads ${{ steps.s0.outputs.pr_url }}, but step "s0" runs as this one.',
        0,
      ),
      output: stepReason(
        'Step 2 reads ${{ steps.s0.outputs.url }}, but step "s0" declares no output "url".',
        1,
      ),
      form: stepReason(
        "Step 1 reads ${{ env.HOME }}, which is not ${{ inputs.<name> }}, ${{ steps.<id>.outputs.<key> }}, ${{ steps.<id>.answer.<field> }}, ${{ steps.<id>.dir }}, ${{ steps.<id>.variants }}, ${{ item }} nor ${{ loop.round }}.",
        0,
      ),
    });
  });

  it("makes a flow that reads ${{ item }} with no foreach:, or whose foreach: reads its own items or a later step, not launchable", () => {
    const flows = project(
      [
        file(
          "fine",
          listed("${{ steps.s0.outputs.pr_url }}", "${{ item.label }}"),
        ),
        file("bare", listed(null, "${{ item }}")),
        file("own", listed("${{ item }}", null)),
        file("later", listed("${{ steps.s1.outputs.pr_url }}", null)),
      ],
      ["s0", "s1"],
    );

    expect(
      Object.fromEntries(flows.map(({ ref, problem }) => [ref.name, problem])),
    ).toEqual({
      fine: null,
      bare: stepReason(
        "Step 2 reads ${{ item }}, but the step has no foreach: to take its items from.",
        1,
      ),
      own: stepReason(
        "Step 2 reads ${{ item }} in its foreach:, but the list does not read its own items.",
        1,
      ),
      later: stepReason(
        'Step 2 reads ${{ steps.s1.outputs.pr_url }} in its foreach:, but step "s1" runs as this one.',
        1,
      ),
    });
  });

  it("makes a flow with no step, or a file that could not be read, not launchable", () => {
    const flows = project(
      [
        file("empty", definition()),
        {
          name: "broken",
          file: "broken.yaml",
          definition: null,
          problem: reason("The YAML is not valid."),
        },
      ],
      [],
    );

    expect(flows.map(({ ref, problem }) => [ref.name, problem])).toEqual([
      ["broken", reason("The YAML is not valid.")],
      ["empty", reason("The flow has no step.")],
    ]);
  });

  it("reads a flow from its .yml file like one from a .yaml file", () => {
    const [flow] = project(
      [{ ...file("ship", definition("research")), file: "ship.yml" }],
      ["research"],
    );

    expect(flow).toMatchObject({
      ref: { name: "ship" },
      file: "ship.yml",
      problem: null,
    });
  });

  it("makes a flow with both a .yaml and a .yml file not launchable, naming both, and opens the .yaml one", () => {
    const flows = project(
      [
        { ...file("review", definition("research")), file: "review.yml" },
        file("review", definition("research")),
      ],
      ["research"],
    );

    expect(flows).toEqual([
      {
        ref: { level: "project", repoPath: REPO, name: "review" },
        file: "review.yaml",
        definition: null,
        problem: {
          ...reason("Both `review.yaml` and `review.yml` exist. Keep one."),
          files: ["review.yaml", "review.yml"],
        },
        draft: false,
      },
    ]);
  });

  it("makes a flow whose name has a space not launchable, with a name it could take", () => {
    const [flow] = project(
      [{ ...file("my  flow", definition("research")), file: "my  flow.yml" }],
      ["research"],
    );

    expect(flow?.problem).toEqual(
      reason(
        "The name has a space and cannot be typed after /. Rename the file, for instance `my-flow.yml`.",
      ),
    );
  });

  it("proposes no dash for the spaces around a flow's name", () => {
    const [flow] = project(
      [{ ...file("ship ", definition("research")), file: "ship .yaml" }],
      ["research"],
    );

    expect(flow?.problem?.reason).toContain("for instance `ship.yaml`");
  });

  it("lists the organisation flows under the plugin's namespace, launchable with the organisation skills", () => {
    const flows = resolution.offered([
      organisation(
        [file("ship", definition("northwind:review"))],
        ["northwind:review"],
      ),
      project(
        [file("ship", definition("research", "northwind:review"))],
        ["research", "northwind:review"],
      ),
    ]);

    expect(flows).toEqual([
      {
        ref: { level: "organisation", repoPath: null, name: "northwind:ship" },
        file: "ship.yaml",
        definition: definition("northwind:review"),
        problem: null,
        draft: false,
      },
      {
        ref: { level: "project", repoPath: REPO, name: "ship" },
        file: "ship.yaml",
        definition: definition("research", "northwind:review"),
        problem: null,
        draft: false,
      },
    ]);
  });

  it("refuses an organisation flow that calls a skill of the project, with its reason", () => {
    const [flow] = organisation(
      [file("ship", definition("northwind:review", "research"))],
      ["northwind:review"],
    );

    expect(flow?.problem).toEqual(
      stepReason(
        "Step 2 calls /research, a skill the organisation plugin does not have.",
        1,
      ),
    );
  });

  it("names a script, a question and a choice by their step, and a workflow by its name", () => {
    const frozen = {
      level: "project" as const,
      path: "scripts/check.sh",
      root: "/repo/.verdikt",
      fingerprint: "h1",
      content: "exit 0",
    };
    const shared = {
      transition: "goes-on" as const,
      foreach: null,
      route: null,
      notify: null,
    };

    expect(
      [
        {
          ...shared,
          kind: "script" as const,
          id: "check",
          script: frozen,
          confirm: false,
          variantStep: null,
          timeoutMs: 600_000,
          outputs: null,
          secrets: [],
        },
        {
          ...shared,
          kind: "ask" as const,
          id: "review",
          question: "Good?",
          fields: [],
          outputs: null,
        },
        {
          ...shared,
          kind: "workflow" as const,
          id: "deep",
          workflow: "ship-deep",
          script: frozen,
          args: null,
          agent: null,
          model: "opus",
          effort: "medium" as const,
          variantStep: null,
          outputs: [],
        },
      ].map((step) => resolution.doesOf(step)),
    ).toEqual(["check", "review", "workflow ship-deep"]);
  });

  describe("the MCP servers a skill step gets", () => {
    const linear: McpServer = {
      kind: "remote",
      name: "linear",
      origin: "project",
      url: "https://mcp.linear.app/mcp",
    };

    it("launches a flow whose skill steps name declared servers", () => {
      expect(
        serverProblemAt({
          level: "project",
          steps: [["linear"], []],
          servers: { servers: [linear], problem: null },
        }),
      ).toBeNull();
    });

    it("refuses a server no declaration names, at its step, worded for where the flow lives", () => {
      expect(
        serverProblemAt({
          level: "project",
          steps: [[], ["linear", "sentry"]],
          servers: { servers: [linear], problem: null },
        }),
      ).toEqual(
        stepReason(
          "Step 2 gives the agent the MCP server sentry, which neither .verdikt/mcp.yaml nor the organisation plugin's mcp.yaml declares.",
          1,
        ),
      );
      expect(
        serverProblemAt({
          level: "organisation",
          steps: [["sentry"]],
          servers: NO_MCP_SERVERS,
        }),
      ).toEqual(
        stepReason(
          "Step 1 gives the agent the MCP server sentry, which the organisation plugin's mcp.yaml does not declare.",
          0,
        ),
      );
    });

    it("refuses an MCP server on a step whose agent cannot use one, before looking for its declaration, and lets Claude use it", () => {
      expect(
        problemWith(
          withAgents([[], ["sentry"], []], [null, "codex", "codex"]),
          [],
        ),
      ).toEqual(
        stepReason(
          "Step 2 gives Codex the MCP server sentry, but Codex can't use MCP servers yet; only Claude does.",
          1,
        ),
      );
      expect(
        problemWith(
          withAgents([["linear"], ["linear"], []], ["claude", null, "codex"]),
          [linear],
        ),
      ).toBeNull();
    });

    it("says why a declaration file could not be read when a server is missing", () => {
      expect(
        serverProblemAt({
          level: "personal",
          steps: [["linear"]],
          servers: {
            servers: [],
            problem: ".verdikt/mcp.yaml: The YAML is not valid.",
          },
        }),
      ).toEqual(
        stepReason(
          "Step 1 gives the agent the MCP server linear, which neither .verdikt/mcp.yaml nor the organisation plugin's mcp.yaml declares. .verdikt/mcp.yaml: The YAML is not valid.",
          0,
        ),
      );
    });
  });

  describe("at a repo's base ref", () => {
    it("keeps a flow the working tree holds unchanged as merged, checked against the base ref's skills only, with no local copy", () => {
      const ship = file("ship", definition("review"));

      expect(
        atBase({
          base: { files: [ship], skills: [] },
          workingTree: { files: [ship], skills: ["review"] },
        }),
      ).toEqual({
        flows: [{ name: "ship", draft: false, launchable: false }],
        locals: [],
      });
    });

    it("keeps the base flow of a name the working tree holds otherwise, beside a local copy that names its changed file", () => {
      expect(
        atBase({
          base: {
            files: [file("ship", definition("review"))],
            skills: ["review"],
          },
          workingTree: {
            files: [file("ship", definition("review", "polish"))],
            skills: ["polish"],
          },
        }),
      ).toEqual({
        flows: [{ name: "ship", draft: false, launchable: true }],
        locals: [
          {
            name: "ship",
            draft: true,
            launchable: true,
            files: [
              {
                path: ".verdikt/flows/ship.yaml",
                change: "changed",
                discarded: true,
              },
            ],
          },
        ],
      });
    });

    it("lists a flow the base ref lacks as a local draft only, its file new", () => {
      expect(
        atBase({
          base: { files: [], skills: [] },
          workingTree: {
            files: [file("tidy", definition("polish"))],
            skills: ["polish"],
          },
        }),
      ).toEqual({
        flows: [{ name: "tidy", draft: true, launchable: true }],
        locals: [
          {
            name: "tidy",
            draft: true,
            launchable: true,
            files: [
              {
                path: ".verdikt/flows/tidy.yaml",
                change: "new",
                discarded: true,
              },
            ],
          },
        ],
      });
    });

    it("makes a local copy of a flow whose file is unchanged but whose script differs from the base ref", () => {
      const ship = file("ship", {
        ...definition(),
        steps: [script("scripts/build.sh", 3)],
      });

      expect(
        atBase({
          base: { files: [ship], skills: [] },
          workingTree: { files: [ship], skills: [] },
          changedScripts: new Map([
            [
              "scripts/build.sh",
              { path: "scripts/build.sh", change: "changed", discarded: true },
            ],
          ]),
        }).locals,
      ).toEqual([
        expect.objectContaining({
          name: "ship",
          files: [
            { path: "scripts/build.sh", change: "changed", discarded: true },
          ],
        }),
      ]);
    });

    it("makes a local copy of a flow whose skill differs from the base ref, named by its step or by an item of its list", () => {
      const skillStep = definition("review").steps[0];
      const ship = file("ship", definition("review"));
      const compare = file("compare", {
        ...definition(),
        steps: [
          {
            ...skillStep,
            skill: "plan",
            foreach: JSON.stringify([{ skill: "review" }]),
          } as Step,
        ],
      });
      const other = file("other", definition("plan"));
      const files = [ship, compare, other];
      const review: LocalFileChange[] = [
        {
          path: ".claude/skills/review/SKILL.md",
          change: "changed",
          discarded: true,
        },
      ];

      expect(
        atBase({
          base: { files, skills: ["review", "plan"] },
          workingTree: { files, skills: ["review", "plan"] },
          changedSkills: new Map([["review", review]]),
        }).locals.map((local) => [local.name, local.files]),
      ).toEqual([
        ["compare", review],
        ["ship", review],
      ]);
    });

    it("lists merged flows and local drafts together by name", () => {
      const { flows } = atBase({
        base: {
          files: [
            file("alpha", definition("review")),
            file("ship", definition("review")),
          ],
          skills: ["review"],
        },
        workingTree: {
          files: [file("check", definition("review"))],
          skills: [],
        },
      });
      const names = flows.map(({ name }) => name);

      expect(names).toEqual(["alpha", "check", "ship"]);
    });

    it("keeps a merged flow the working tree deleted, with no local copy to launch", () => {
      expect(
        atBase({
          base: {
            files: [file("ship", definition("review"))],
            skills: ["review"],
          },
          workingTree: { files: [], skills: [] },
        }),
      ).toEqual({
        flows: [{ name: "ship", draft: false, launchable: true }],
        locals: [],
      });
    });

    it("makes every file of a name local once one of them differs, so a second file left only in the working tree is still caught", () => {
      const ship = file("ship", definition("review"));
      const shipYml = { ...ship, file: "ship.yml" };

      expect(
        atBase({
          base: { files: [ship], skills: ["review"] },
          workingTree: { files: [ship, shipYml], skills: [] },
        }).locals,
      ).toEqual([
        {
          name: "ship",
          draft: true,
          launchable: false,
          files: [
            { path: ".verdikt/flows/ship.yml", change: "new", discarded: true },
          ],
        },
      ]);
    });
  });

  describe("the routes of a version 2 flow", () => {
    it("launches a flow whose steps go back with a max:, forward, or to the end", () => {
      expect(
        problemOf(
          routed(
            { id: "build" },
            {
              id: "review",
              outputs: ["kind"],
              route: table(
                { fail: "build", pass: "ship" },
                { max: 3, answer: { step: "review", key: "kind" } },
              ),
            },
            {
              id: "ship",
              route: { ...table({}), next: { kind: "jump", to: to("end") } },
            },
          ),
        ),
      ).toBeNull();
    });

    it("refuses a next: to a step the flow does not have, at the next: line", () => {
      expect(
        problemOf(routed({ id: "build", route: table({ pass: "shp" }) })),
      ).toEqual({
        ...stepReason(
          'Step 1 goes to "shp", a step the flow does not have.',
          0,
        ),
        place: NEXT_LINE,
      });
    });

    it("refuses a step that goes back with no max:, and a max: with no step to go back to", () => {
      expect(
        problemOf(
          routed(
            { id: "build" },
            { id: "review", route: table({ fail: "build" }) },
          ),
        )?.reason,
      ).toBe(
        "Step 2 goes back to an earlier step with no max:; a step that goes back says how many rounds it may.",
      );
      expect(
        problemOf(
          routed(
            { id: "build", route: table({ pass: "ship" }, { max: 2 }) },
            { id: "ship" },
          ),
        )?.reason,
      ).toBe("Step 1 has max: but goes back to no step.");
    });

    it("refuses a step no route reaches, at its own line", () => {
      expect(
        problemOf(
          routed(
            { id: "build", route: table({ pass: "ship", fail: "end" }) },
            { id: "lint" },
            { id: "ship" },
          ),
        ),
      ).toEqual({
        ...stepReason("Step 2 is never reached: no step goes to it.", 1),
        place: runLine(4),
      });
    });

    it("refuses an answer: from a step that runs later or an output no step declares", () => {
      const answer = { step: "review", key: "kind" };
      expect(
        problemOf(
          routed(
            { id: "build", route: table({ pass: "review" }, { answer }) },
            { id: "review", outputs: ["kind"] },
          ),
        )?.reason,
      ).toBe(
        'Step 1 answers with ${{ steps.review.outputs.kind }}, but step "review" runs after this one.',
      );
      expect(
        problemOf(
          routed(
            { id: "build" },
            { id: "review", route: table({ pass: "end" }, { answer }) },
          ),
        )?.reason,
      ).toBe(
        'Step 2 answers with ${{ steps.review.outputs.kind }}, but step "review" declares no output "kind".',
      );
    });
  });

  describe("the session a step starts in", () => {
    it("launches a flow whose step reuses or forks the conversation of the skill step before it", () => {
      expect(
        withScript([
          skillAt("plan", { line: 2, session: "new" }),
          skillAt("review", { line: 3, session: "reuse" }),
          skillAt("review", { line: 4, session: "fork" }),
        ]),
      ).toBeNull();
    });

    it("refuses a first step that reuses or forks, at its line, since no step runs before it", () => {
      expect(
        withScript([skillAt("plan", { line: 2, session: "reuse" })]),
      ).toEqual({
        ...stepReason(
          "Step 1 has session: reuse, but no step runs before it to go on from.",
          0,
        ),
        place: runLine(2),
      });
    });

    it("refuses a step that forks after a run: step, which has no conversation, at its line", () => {
      expect(
        withScript([
          skillAt("plan", { line: 2, session: "new" }),
          script("scripts/check.sh", 3),
          skillAt("review", { line: 4, session: "fork" }),
        ]),
      ).toEqual({
        ...stepReason(
          "Step 3 has session: fork, but step 2, a run: step, may run right before it and has no conversation.",
          2,
        ),
        place: runLine(4),
      });
    });

    it("refuses a step that reuses when a run: step may jump to it, though a skill step is above it", () => {
      const check = {
        ...script("scripts/check.sh", 2),
        id: "check",
        route: table({ ok: "review", failed: "plan" }),
      };
      expect(
        withScript([
          check,
          { ...skillAt("plan", { line: 3, session: "new" }), id: "plan" },
          { ...skillAt("review", { line: 4, session: "reuse" }), id: "review" },
        ])?.reason,
      ).toBe(
        "Step 3 has session: reuse, but step 1, a run: step, may run right before it and has no conversation.",
      );
    });

    it("refuses a step that reuses or forks with an agent that cannot go on from a conversation, at its line", () => {
      expect(
        withScript([
          skillAt("plan", { line: 2, session: "new" }),
          {
            ...skillAt("review", { line: 3, session: "reuse" }),
            agent: "codex",
          },
        ]),
      ).toEqual({
        ...stepReason(
          "Step 2 has session: reuse, but Codex can't go on from a conversation yet; only Claude does.",
          1,
        ),
        place: runLine(3),
      });
    });

    it("refuses a step that forks the conversation of a step run by another agent, and lets two Claude steps share one", () => {
      expect(
        withScript([
          { ...skillAt("plan", { line: 2, session: "new" }), agent: "codex" },
          skillAt("review", { line: 3, session: "fork" }),
        ]),
      ).toEqual({
        ...stepReason(
          "Step 2 has session: fork, but step 1 runs with Codex and step 2 with Claude.",
          1,
        ),
        place: runLine(3),
      });
      expect(
        withScript([
          { ...skillAt("plan", { line: 2, session: "new" }), agent: "claude" },
          skillAt("review", { line: 3, session: "reuse" }),
        ]),
      ).toBeNull();
    });

    it("launches a flow whose Codex steps start new sessions, a foreach: one and the judge of a choose: step among them", () => {
      expect(
        withScript([
          {
            ...skillAt("plan", { line: 2, session: "new" }),
            id: "build",
            agent: "codex",
            foreach: "[a, b]",
          },
          {
            ...skillAt("review", { line: 3, session: "new" }),
            id: "judge",
            agent: "codex",
            outputs: [
              {
                key: "choice",
                type: "text",
                required: true,
                secret: false,
                refresh: null,
                show: true,
              },
            ],
          },
          {
            kind: "choose",
            id: null,
            variants: "build",
            question: null,
            judge: { step: "judge", key: null },
            decides: false,
            notify: null,
            place: runLine(4),
            route: null,
          },
        ]),
      ).toBeNull();
    });

    it("refuses a step that reuses right after an ask: step, which has no conversation", () => {
      expect(
        withScript([
          skillAt("plan", { line: 2, session: "new" }),
          asked({ line: 3 }),
          skillAt("review", { line: 4, session: "reuse" }),
        ])?.reason,
      ).toBe(
        "Step 3 has session: reuse, but step 2, an ask: step, may run right before it and has no conversation.",
      );
    });
  });

  describe("the answer of an ask: step", () => {
    it("launches a flow whose later step reads a field of the answer, or the button chosen", () => {
      expect(
        readingAnswer(
          "${{ steps.decide.answer.scope }} ${{ steps.decide.answer.outcome }}",
        ),
      ).toBeNull();
    });

    it("refuses a field the question does not ask, and its answer read as outputs", () => {
      expect(readingAnswer("${{ steps.decide.answer.size }}")?.reason).toBe(
        'Step 2 reads ${{ steps.decide.answer.size }}, but the answer of step "decide" has no field "size".',
      );
      expect(readingAnswer("${{ steps.decide.outputs.scope }}")?.reason).toBe(
        'Step 2 reads ${{ steps.decide.outputs.scope }}, but step "decide" is an ask: step: read its answer as ${{ steps.decide.answer.<field> }}.',
      );
    });
  });
});
