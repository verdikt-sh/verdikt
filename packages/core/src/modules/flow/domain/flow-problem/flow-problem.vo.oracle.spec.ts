import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { FlowProblem } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Fault =
  | { kind: "unknown key"; key: string; closest: string | null; line: number }
  | { kind: "not valid"; cause: string | null; line: number }
  | { kind: "two files"; name: string }
  | { kind: "a space"; suggested: string }
  | { kind: "no skill"; step: number; line: number };

interface History {
  faults: readonly Fault[];
}

interface Said {
  reason: string;
  full: string;
  summary: string;
  files: readonly string[];
  isOfFile: boolean;
}

const FLOW_FILE = "review.yaml";
const LINES = [1, 12];

const EVERY_FAULT: Fault[] = [
  ...LINES.flatMap((line): Fault[] => [
    { kind: "unknown key", key: "stpes", closest: "steps", line },
    { kind: "unknown key", key: "colour", closest: null, line },
    { kind: "not valid", cause: "nested mappings are not allowed", line },
    { kind: "not valid", cause: "Expected v1.2", line },
    { kind: "not valid", cause: null, line },
    { kind: "no skill", step: 0, line },
    { kind: "no skill", step: 9, line },
  ]),
  { kind: "two files", name: "review" },
  { kind: "two files", name: "ship.old" },
  { kind: "a space", suggested: "my-flow.yml" },
];

function saidOf(fault: Fault): Said {
  const own = { files: [FLOW_FILE], isOfFile: true };
  if (fault.kind === "unknown key") {
    const hint =
      fault.closest === null ? "" : ` Did you mean \`${fault.closest}\`?`;
    const shownHint =
      fault.closest === null ? "" : ` Did you mean ${fault.closest}?`;
    const reason = `Unknown key \`${fault.key}\`.${hint}`;
    return {
      ...own,
      reason,
      full: reason,
      summary: `Line ${String(fault.line)}: unknown key ${fault.key}.${shownHint}`,
    };
  }
  if (fault.kind === "not valid") {
    return {
      ...own,
      reason: "The YAML is not valid.",
      full:
        fault.cause === null
          ? "The YAML is not valid."
          : `The YAML is not valid: ${fault.cause}.`,
      summary: `Line ${String(fault.line)}: the YAML is not valid.`,
    };
  }
  if (fault.kind === "two files") {
    const files = [`${fault.name}.yaml`, `${fault.name}.yml`];
    const reason = `Both \`${files.join("` and `")}\` exist. Keep one.`;
    return {
      reason,
      full: reason,
      summary: `Both ${files.join(" and ")} exist. Keep one.`,
      files,
      isOfFile: true,
    };
  }
  if (fault.kind === "a space") {
    const start =
      "The name has a space and cannot be typed after /. Rename the file, for instance";
    const reason = `${start} \`${fault.suggested}\`.`;
    return {
      ...own,
      reason,
      full: reason,
      summary: `${start} ${fault.suggested}.`,
    };
  }
  const reason = `Step ${String(fault.step + 1)} has no skill.`;
  return {
    ...own,
    reason,
    full: reason,
    summary: `Line ${String(fault.line)}: step ${String(fault.step + 1)} has no skill.`,
    isOfFile: false,
  };
}

function model({ faults }: History): Observation[] {
  return faults.flatMap((fault) => {
    const { reason, full, summary, files, isOfFile } = saidOf(fault);
    return [
      { checkpoint: "words", value: { fault, reason, full, summary } },
      { checkpoint: "where", value: { fault, files, isOfFile } },
    ];
  });
}

function problemOf(fault: Fault): FlowProblem {
  if (fault.kind === "unknown key") {
    return {
      ...FlowProblemVO.ofReason(
        FlowProblemVO.unknownKeyReason(fault.key, fault.closest),
      ),
      place: { line: fault.line, column: null, excerpt: [] },
    };
  }
  if (fault.kind === "not valid") {
    return {
      ...FlowProblemVO.ofReason("The YAML is not valid."),
      cause: fault.cause,
      place: { line: fault.line, column: 3, excerpt: [] },
    };
  }
  if (fault.kind === "two files") {
    return FlowProblemVO.twoFiles([`${fault.name}.yaml`, `${fault.name}.yml`]);
  }
  if (fault.kind === "a space") {
    return FlowProblemVO.nameWithSpace(fault.suggested);
  }
  return {
    ...FlowProblemVO.ofStep(
      FlowProblemVO.noSkillReason(fault.step),
      fault.step,
    ),
    place: { line: fault.line, column: null, excerpt: [] },
  };
}

type Changed = (problem: FlowProblem) => FlowProblem;

function driverWith(changed: Changed): Driver<History> {
  return ({ faults }, observe) => {
    for (const fault of faults) {
      const problem = changed(problemOf(fault));
      const read = new FlowProblemVO(problem);
      observe("words", {
        fault,
        reason: problem.reason,
        full: read.fullReason(),
        summary: read.summary(),
      });
      observe("where", {
        fault,
        files: read.filesOr(FLOW_FILE),
        isOfFile: read.isOfFile(),
      });
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "flow problem",
  owns: [
    "packages/core/src/modules/flow/domain/flow-problem/flow-problem.vo.ts",
  ],
  laws: [
    {
      id: "says-what-is-wrong-on-one-line",
      statement:
        "a flow problem says its reason, with the parser's words after it when it has some, and the list shows the reason alone after its line, without code marks",
      authority:
        'ADR-0165: "The list shows one line, `Line 3: unknown key stpes. Did you mean steps?`", "Unknown key `stpes`.", "Did you mean `steps`?", "Both `<name>.yaml` and `<name>.yml` exist. Keep one.", "a problem that suggests the name with dashes"; flow-problem.spec "adds the parser\'s words to the reason in full"; flow-disk-contract "Step N has no skill."',
    },
    {
      id: "says-where-it-lies",
      statement:
        "a flow problem names the flow's own file, or both files of one name, and only the problem of a step is not one of the file",
      authority:
        'ADR-0173: "the flow\'s own file, or both files of the problem of two files"; ADR-0165: "the flow problem of a step carries the step it is on, which is how the detail tells it from a problem of the file"',
    },
  ],
  limits:
    "The words of each problem as the reader and the resolution build them. The place, the excerpt and the closest key are the file reader's.",
  checkpoints: {
    words: "says-what-is-wrong-on-one-line",
    where: "says-where-it-lies",
  },
  histories: fc.record({
    faults: fc.array(fc.constantFrom(...EVERY_FAULT), {
      minLength: 1,
      maxLength: 4,
    }),
  }),
  constructed: { "every chosen fault": { faults: EVERY_FAULT } },
  model,
  driver: driverWith((problem) => problem),
  reach: {
    states: ["unknown key", "not valid", "two files", "a space", "no skill"],
    classify: ({ faults }) => faults.map(({ kind }) => kind),
  },
  calibrations: [
    {
      name: "a problem that forgets its files",
      laws: ["says-where-it-lies"],
      driver: driverWith((problem) => ({ ...problem, files: null })),
    },
    {
      name: "a problem that forgets the parser's words",
      laws: ["says-what-is-wrong-on-one-line"],
      driver: driverWith((problem) => ({ ...problem, cause: null })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Fault>(ORACLE, {
  starts: { "no fault": null },
  actions: Object.fromEntries(
    EVERY_FAULT.map((fault) => [JSON.stringify(fault), fault]),
  ),
  history: ({ actions }) => ({ faults: actions }),
  admissible: ({ actions }) => actions.length <= 1,
  state: null,
});
