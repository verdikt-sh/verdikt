import type {
  FlowDefinition,
  FlowFile,
  FlowProblem,
  ProblemPlace,
  ScriptPresence,
  ScriptStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { describe, expect, it } from "vitest";

const REPO = "/code/platform";

function definition(...skills: string[]): FlowDefinition {
  return {
    description: null,
    model: null,
    effort: null,
    permissions: null,
    inputs: [],
    requires: [],
    steps: skills.map((skill) => ({
      kind: "skill",
      id: null,
      skill,
      args: null,
      transition: "waits",
      model: null,
      effort: null,
      outputs: null,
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

const resolution = new FlowResolutionDomainService(
  new StepIdDomainService(),
  new FlowReferenceDomainService(),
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
  });
}

function runLine(line: number): ProblemPlace {
  return {
    line,
    column: null,
    excerpt: [{ number: line, text: "  - run: ./x", mark: null }],
  };
}

function script(path: string, line: number): ScriptStep {
  return {
    kind: "script",
    id: null,
    path,
    timeoutMs: 600_000,
    place: runLine(line),
    outputs: null,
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
  });
}

function atBase(
  base: { files: FlowFile[]; skills: string[] },
  workingTree: { files: FlowFile[]; skills: string[] },
) {
  return resolution
    .atBase({
      level: "project",
      repoPath: REPO,
      namespace: null,
      base: { ...base, scripts: NO_SCRIPTS },
      workingTree: { ...workingTree, scripts: NO_SCRIPTS },
    })
    .map(({ ref, draft, problem }) => ({
      name: ref.name,
      draft,
      launchable: problem === null,
    }));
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
              { key: "pr_url", type: "url", required: true, secret: false },
            ],
          }
        : step,
    ),
  };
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
            { kind: "unknown", type: "bash" },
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

  it("makes a flow whose args read an unknown input, an unknown or later step, or an undeclared output not launchable, naming the step", () => {
    const flows = project(
      [
        file(
          "fine",
          withArgs([
            "${{ inputs.issue }} as ${{ inputs.issue.type }}",
            "review ${{ steps.s0.outputs.pr_url }}",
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
        "Step 1 reads ${{ env.HOME }}, which is not ${{ inputs.<name> }} nor ${{ steps.<id>.outputs.<key> }}.",
        0,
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

  describe("at a repo's base ref", () => {
    it("keeps a flow the working tree holds unchanged as merged, checked against the base ref's skills only", () => {
      const ship = file("ship", definition("review"));

      expect(
        atBase(
          { files: [ship], skills: [] },
          { files: [ship], skills: ["review"] },
        ),
      ).toEqual([{ name: "ship", draft: false, launchable: false }]);
    });

    it("makes a flow the base ref lacks, or holds otherwise, a local draft checked against the skills of both", () => {
      expect(
        atBase(
          { files: [file("ship", definition("review"))], skills: ["review"] },
          {
            files: [
              file("ship", definition("review", "polish")),
              file("tidy", definition("polish")),
            ],
            skills: ["polish"],
          },
        ),
      ).toEqual([
        { name: "ship", draft: true, launchable: true },
        { name: "tidy", draft: true, launchable: true },
      ]);
    });

    it("keeps a merged flow the working tree deleted", () => {
      expect(
        atBase(
          { files: [file("ship", definition("review"))], skills: ["review"] },
          { files: [], skills: [] },
        ),
      ).toEqual([{ name: "ship", draft: false, launchable: true }]);
    });

    it("makes every file of a name a draft once one of them differs, so a second file left only in the working tree is still caught", () => {
      const ship = file("ship", definition("review"));
      const shipYml = { ...ship, file: "ship.yml" };

      expect(
        atBase(
          { files: [ship], skills: ["review"] },
          { files: [ship, shipYml], skills: [] },
        ),
      ).toEqual([{ name: "ship", draft: true, launchable: false }]);
    });
  });
});
