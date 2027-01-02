import type {
  FlowSnapshot,
  InputValue,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { LaunchNoteDomainService } from "@repo/core/modules/flow/domain/services/launch-note/launch-note.domain-service";
import { describe, expect, it } from "vitest";

const notes = new LaunchNoteDomainService(
  new FlowInputDomainService(),
  new FlowReferenceDomainService(),
);

const SHOW: SnapshotStep = {
  kind: "script",
  id: "show",
  script: {
    level: "project",
    root: "/code/demo",
    path: ".verdikt/scripts/context.sh",
    fingerprint: "f",
    content: "#!/bin/sh\n",
  },
  timeoutMs: 1000,
  transition: "goes-on",
  foreach: null,
  variantStep: null,
  outputs: null,
  route: null,
  secrets: [],
  confirm: false,
  notify: null,
};

const REVIEW: SnapshotStep = {
  kind: "skill",
  id: "review",
  skill: "code-review",
  args: null,
  transition: "waits",
  model: "opus",
  effort: "high",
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
};

const ASK: SnapshotStep = {
  kind: "ask",
  id: "ship",
  question: "Ship it?",
  fields: [],
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function input(value: Partial<InputValue>): InputValue {
  return { name: "name", value: "Ada", type: "text", secret: false, ...value };
}

function noteOf(
  flow: Partial<FlowSnapshot>,
  { start = "origin/main" }: { start?: string | null } = {},
): string {
  return notes.noteOf({
    title: "Inputs for Ada",
    start,
    flow: {
      name: "inputs",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: [SHOW],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
      ...flow,
    },
  });
}

describe("LaunchNoteDomainService", () => {
  it("tells the title, the command, the branch, the inputs and the steps, in that order", () => {
    expect(
      noteOf({
        inputs: [
          input({}),
          input({ name: "count", value: "2", type: "number" }),
        ],
        steps: [SHOW, REVIEW, ASK],
      }),
    ).toBe(
      [
        "# Inputs for Ada",
        "",
        "/inputs Ada",
        "",
        "Started from `origin/main`.",
        "",
        "## Inputs",
        "",
        "| Input | Value |",
        "| --- | --- |",
        "| name | Ada |",
        "| count | 2 |",
        "",
        "## Steps",
        "",
        "1. **show** · script · `.verdikt/scripts/context.sh`",
        "2. **review** · skill · `/code-review`",
        "3. **ship** · question",
        "",
      ].join("\n"),
    );
  });

  it("shows no Inputs for a flow launched with none, and the text typed after its token", () => {
    const note = noteOf({ argument: "Fix the login" });

    expect(note).toContain("\n/inputs Fix the login\n");
    expect(note).not.toContain("## Inputs");
  });

  it("never holds the value of a secret input, typed after the token or in the form", () => {
    const secret = input({ name: "code", value: "s3cret", secret: true });

    const typed = noteOf({
      argument: "s3cret",
      argumentSecret: true,
      inputs: [secret],
    });
    const filled = noteOf({ inputs: [secret] });

    expect(typed).toContain("\n/inputs ••••\n");
    expect(filled).toContain("\n/inputs\n");
    for (const note of [typed, filled]) {
      expect(note).toContain("| code | •••• |");
      expect(note).not.toContain("s3cret");
    }
  });

  it("keeps a value on its row and as it was typed, whatever it holds", () => {
    const note = noteOf({
      inputs: [
        input({ value: "a | b\n*c*" }),
        input({ name: "repos", value: "api\nweb", type: "list" }),
        input({ name: "page", value: "https://x.dev/~a_b", type: "url" }),
        input({ name: "file", value: "src/my_file_name.ts", type: "path" }),
      ],
    });

    expect(note).toContain(
      [
        String.raw`| name | a \| b \*c\* |`,
        "| repos | api, web |",
        "| page | https://x.dev/~a_b |",
        "| file | src/my_file_name.ts |",
      ].join("\n"),
    );
  });

  it("names no branch when there is none to name", () => {
    expect(noteOf({}, { start: null })).not.toContain("Started from");
  });
});
