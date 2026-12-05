import type {
  FlowDefinition,
  FlowFile,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { describe, expect, it } from "vitest";

const REPO = "/code/platform";

function definition(...skills: string[]): FlowDefinition {
  return {
    description: null,
    model: null,
    effort: null,
    permissions: null,
    steps: skills.map((skill) => ({
      kind: "skill",
      skill,
      transition: "waits",
      model: null,
      effort: null,
    })),
  };
}

function file(name: string, flow: FlowDefinition): FlowFile {
  return { name, definition: flow, problem: null };
}

const resolution = new FlowResolutionDomainService();

function project(files: FlowFile[], skills: string[]) {
  return resolution.inFolder({
    level: "project",
    repoPath: REPO,
    files,
    skills,
    namespace: null,
  });
}

function personal(files: FlowFile[], skills: string[]) {
  return resolution.inFolder({
    level: "personal",
    repoPath: null,
    files,
    skills,
    namespace: null,
  });
}

function organisation(files: FlowFile[], skills: string[]) {
  return resolution.inFolder({
    level: "organisation",
    repoPath: null,
    files,
    skills,
    namespace: "northwind",
  });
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
        definition: definition("review"),
        problem: null,
      },
      {
        ref: { level: "project", repoPath: REPO, name: "ship" },
        definition: definition("research", "implement"),
        problem: null,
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

    expect(flow?.problem).toBe(
      "Step 2 calls /deploy, a skill this repo does not have.",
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
    expect(flow?.problem).toBe('Step 2 has an unknown type, "bash".');
  });

  it("makes a flow with no step, or a file that could not be read, not launchable", () => {
    const flows = project(
      [
        file("empty", definition()),
        { name: "broken", definition: null, problem: "The YAML is not valid." },
      ],
      [],
    );

    expect(flows.map(({ ref, problem }) => [ref.name, problem])).toEqual([
      ["broken", "The YAML is not valid."],
      ["empty", "The flow has no step."],
    ]);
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
        definition: definition("northwind:review"),
        problem: null,
      },
      {
        ref: { level: "project", repoPath: REPO, name: "ship" },
        definition: definition("research", "northwind:review"),
        problem: null,
      },
    ]);
  });

  it("refuses an organisation flow that calls a skill of the project, with its reason", () => {
    const [flow] = organisation(
      [file("ship", definition("northwind:review", "research"))],
      ["northwind:review"],
    );

    expect(flow?.problem).toBe(
      "Step 2 calls /research, a skill the organisation plugin does not have.",
    );
  });
});
