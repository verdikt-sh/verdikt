import type {
  Flow,
  FlowFile,
  FlowProblem,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LocalFileChange,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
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
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Place = "base" | "organisation" | "personal" | "tree";

type Content =
  | "calls a tree skill"
  | "calls its own skill"
  | "not valid"
  | "of a newer version"
  | "runs a changed script"
  | "with no step";

interface Action {
  place: Place;
  name: string;
  extension: ".yaml" | ".yml";
  content: Content | null;
}

interface History {
  actions: readonly Action[];
}

const REPO = "/code/platform";
const NAMESPACE = "acme";
const TREE_SKILL = "polish";
const SCRIPT = "scripts/check.sh";
const CHANGED_SCRIPT: LocalFileChange = {
  path: SCRIPT,
  change: "changed",
  discarded: true,
};
const CHANGED = new Map([[SCRIPT, CHANGED_SCRIPT]]);
const FOLDER = ".verdikt/flows";
const SKILLS: Record<Place, string[]> = {
  base: ["review", "acme:review"],
  tree: [TREE_SKILL],
  organisation: ["acme:review"],
  personal: ["review", "acme:review"],
};
const OWN_SKILL: Record<Place, string> = {
  base: "review",
  tree: "review",
  organisation: "acme:review",
  personal: "review",
};
const NOT_VALID: FlowProblem = {
  reason: "The YAML is not valid.",
  cause: "nested mappings are not allowed",
  place: { line: 2, column: 1, excerpt: [] },
  step: null,
  files: null,
};
const PLACES: Place[] = ["base", "tree", "organisation", "personal"];
const CONTENTS: Content[] = [
  "calls its own skill",
  "calls a tree skill",
  "of a newer version",
  "with no step",
  "not valid",
];

const EVERY_ACTION: Action[] = PLACES.flatMap((place) => [
  ...([".yaml", ".yml"] as const).flatMap((extension) => [
    ...[...CONTENTS, null].map((content) => ({
      place,
      name: "ship",
      extension,
      content,
    })),
    {
      place,
      name: "my  flow",
      extension,
      content: "calls its own skill" as const,
    },
  ]),
  {
    place,
    name: "audit",
    extension: ".yaml" as const,
    content: "calls its own skill" as const,
  },
  ...(["calls its own skill", "runs a changed script", null] as const).map(
    (content) => ({
      place,
      name: "check",
      extension: ".yaml" as const,
      content,
    }),
  ),
]);

function skillStep(skill: string): Step {
  return {
    kind: "skill",
    skill,
    args: null,
    transition: "waits",
    model: null,
    effort: null,
    id: null,
    session: "new",
    notify: null,
    confirm: false,
    mcp: [],
    agent: null,
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared",
    outputs: null,
    place: null,
    route: null,
  };
}

const SCRIPT_STEP: Step = {
  kind: "script",
  path: SCRIPT,
  timeoutMs: 60_000,
  secrets: [],
  id: null,
  notify: null,
  confirm: false,
  foreach: null,
  keep: null,
  state: [],
  budget: null,
  workspace: "shared",
  outputs: null,
  place: null,
  route: null,
};

function stepsOf(content: Content, place: Place): Step[] {
  const own = skillStep(OWN_SKILL[place]);
  switch (content) {
    case "calls its own skill":
      return [own];
    case "calls a tree skill":
      return [own, skillStep(TREE_SKILL)];
    case "of a newer version":
      return [own, { kind: "unknown", type: "bash", place: null }];
    case "runs a changed script":
      return [SCRIPT_STEP];
    case "not valid":
    case "with no step":
      break;
  }
  return [];
}

function fileOf({ place, name, extension, content }: Action): FlowFile[] {
  if (content === null) return [];
  const isRead = content !== "not valid";
  return [
    {
      name,
      file: `${name}${extension}`,
      definition: isRead
        ? {
            version: 1,
            title: null,
            description: null,
            inputs: [],
            keep: null,
            onCheckout: false,
            places: { steps: null, ids: [], references: [] },
            requires: [],
            model: null,
            effort: null,
            permissions: null,
            steps: stepsOf(content, place),
          }
        : null,
      problem: isRead ? null : NOT_VALID,
    },
  ];
}

function filesOf({ actions }: History, place: Place): Action[] {
  const files = new Map<string, Action>();
  for (const action of actions) {
    if (action.place !== place) continue;
    const file = `${action.name}${action.extension}`;
    files.delete(file);
    if (action.content !== null) files.set(file, action);
  }
  return [...files.values()];
}

function problem(reason: string, step: number | null = null): FlowProblem {
  return { reason, cause: null, place: null, step, files: null };
}

interface Listed {
  files: readonly Action[];
  place: Place;
  isDraft: boolean;
}

function problemOf({ files, place, isDraft }: Listed): FlowProblem | null {
  const [file] = files;
  if (file === undefined) return null;
  const { name, extension, content } = file;
  if (files.length > 1) {
    return {
      ...problem(`Both \`${name}.yaml\` and \`${name}.yml\` exist. Keep one.`),
      files: [`${name}.yaml`, `${name}.yml`],
    };
  }
  if (name.includes(" ")) {
    return problem(
      `The name has a space and cannot be typed after /. Rename the file, for instance \`my-flow${extension}\`.`,
    );
  }
  const holder =
    place === "organisation" ? "the organisation plugin" : "this repo";
  switch (content) {
    case "not valid":
      return NOT_VALID;
    case "with no step":
      return problem("The flow has no step.");
    case "of a newer version":
      return problem('Step 2 has an unknown type, "bash".', 1);
    case "calls a tree skill":
      return isDraft
        ? null
        : problem(
            `Step 2 calls /${TREE_SKILL}, a skill ${holder} does not have.`,
            1,
          );
    case "calls its own skill":
    case "runs a changed script":
    case null:
      break;
  }
  return null;
}

function flowOf(listed: Listed): Flow {
  const { files, place, isDraft } = listed;
  const sorted = files.toSorted((one, other) =>
    one.extension === other.extension ? 0 : one.extension === ".yaml" ? -1 : 1,
  );
  const [first] = sorted;
  const [file] = first === undefined ? [] : fileOf(first);
  if (file === undefined) throw new Error("a flow has a file");
  const isProject = place === "base" || place === "tree";
  return {
    ref: {
      level: isProject ? "project" : place,
      repoPath: isProject ? REPO : null,
      name: place === "organisation" ? `${NAMESPACE}:${file.name}` : file.name,
    },
    file: file.file,
    definition: files.length > 1 ? null : file.definition,
    problem: problemOf({ ...listed, files: sorted }),
    draft: isDraft,
  };
}

function namesOf(files: readonly Action[]): string[] {
  return [...new Set(files.map(({ name }) => name))];
}

function projectFlows(history: History): Flow[] {
  const base = filesOf(history, "base");
  const tree = filesOf(history, "tree");
  return namesOf([...base, ...tree]).map((name) => {
    const merged = base.filter((file) => file.name === name);
    const isDraft = merged.length === 0;
    return flowOf({
      files: isDraft ? tree.filter((file) => file.name === name) : merged,
      place: isDraft ? "tree" : "base",
      isDraft,
    });
  });
}

function changesOf(
  merged: readonly Action[],
  local: readonly Action[],
): LocalFileChange[] {
  const files = ([".yaml", ".yml"] as const).flatMap(
    (extension): LocalFileChange[] => {
      const before = merged.find((file) => file.extension === extension);
      const after = local.find((file) => file.extension === extension);
      const name = (before ?? after)?.name;
      if (name === undefined || before?.content === after?.content) return [];
      const change =
        before === undefined
          ? "new"
          : after === undefined
            ? "deleted"
            : "changed";
      return [
        { path: `${FOLDER}/${name}${extension}`, change, discarded: true },
      ];
    },
  );
  const runsScript = [...merged, ...local].some(
    ({ content }) => content === "runs a changed script",
  );
  return runsScript ? [...files, CHANGED_SCRIPT] : files;
}

function localCopies(history: History): [string, LocalFlow][] {
  const base = filesOf(history, "base");
  const tree = filesOf(history, "tree");
  return namesOf(tree).flatMap((name): [string, LocalFlow][] => {
    const local = tree.filter((file) => file.name === name);
    const files = changesOf(
      base.filter((file) => file.name === name),
      local,
    );
    return files.every(({ change }) => change === "deleted")
      ? []
      : [
          [
            name,
            {
              flow: flowOf({ files: local, place: "tree", isDraft: true }),
              files,
            },
          ],
        ];
  });
}

function byName(locals: [string, LocalFlow][]): [string, LocalFlow][] {
  return locals.toSorted(([one], [other]) => (one < other ? -1 : 1));
}

function folderFlows(
  history: History,
  place: "organisation" | "personal",
): Flow[] {
  const files = filesOf(history, place);
  return namesOf(files).map((name) =>
    flowOf({
      files: files.filter((file) => file.name === name),
      place,
      isDraft: false,
    }),
  );
}

function offered(history: History): Flow[] {
  const personal = folderFlows(history, "personal");
  const isOverruled = ({ ref }: Flow): boolean =>
    personal.some((flow) => flow.ref.name === ref.name);
  return [
    ...folderFlows(history, "organisation"),
    ...projectFlows(history).filter((flow) => !isOverruled(flow)),
    ...personal,
  ].toSorted((one, other) => (one.ref.name < other.ref.name ? -1 : 1));
}

function model(history: History): Observation[] {
  return [
    { checkpoint: "local copies", value: byName(localCopies(history)) },
    { checkpoint: "offered", value: offered(history) },
  ];
}

type Order = (flows: Flow[][]) => Flow[][];

const agents = new StepAgentDomainService();
const references = new FlowReferenceDomainService();
const workflows = new WorkflowStepDomainService(
  agents,
  new FrozenStepDomainService(),
);
const service = new FlowResolutionDomainService(
  new StepIdDomainService(),
  references,
  new FlowRouteDomainService(),
  new LocalCopyDomainService(
    workflows,
    references,
    new ItemOverrideDomainService(
      references,
      new VariantStepDomainService(),
      agents,
    ),
  ),
  new SkillStepDomainService(agents),
  new FlowJoinDomainService(),
  new ForkNestingDomainService(),
  workflows,
);

function driverWith(
  order: Order,
  changedScripts: ReadonlyMap<string, LocalFileChange> = CHANGED,
): Driver<History> {
  return (history, observe) => {
    const files = (place: Place): FlowFile[] =>
      filesOf(history, place).flatMap((action) => fileOf(action));
    const at = (place: Place) => ({
      files: files(place),
      skills: SKILLS[place],
      scripts: new Map([[SCRIPT, "file" as const]]),
      servers: NO_MCP_SERVERS,
    });
    const project = service.atBase({
      level: "project",
      repoPath: REPO,
      namespace: null,
      base: at("base"),
      workingTree: at("tree"),
      changedScripts,
      changedSkills: new Map(),
    });
    observe("local copies", byName([...project.locals]));
    const organisation = service.inFolder({
      level: "organisation",
      repoPath: null,
      namespace: NAMESPACE,
      ...at("organisation"),
    });
    const personal = service.inFolder({
      level: "personal",
      repoPath: null,
      namespace: null,
      ...at("personal"),
    });
    observe(
      "offered",
      service.offered(order([organisation, project.flows, personal])),
    );
  };
}

const ORACLE: Oracle<History> = {
  name: "flow resolution",
  owns: [
    "packages/core/src/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service.ts",
  ],
  laws: [
    {
      id: "offers-each-flow-once-with-its-problem",
      statement:
        "each name is offered once, a personal flow before the project's, a project flow as the base holds it and as a draft only when the base has no file of its name, with the problem that keeps it from launching: two files, a space, no step, a step of an unknown type or a skill its place does not offer",
      authority:
        'ADR-0164: "A personal flow wins over a project flow of the same name", "An organisation flow may call only the organisation\'s skills", "keeps the flow listed but not launchable, with its reason"; ADR-0165: "the flow is listed once, with the problem", "A name with a space [...] is a problem that suggests the name with dashes"; ADR-0218: "keeps its entry read at the base", "A flow missing from the base stays a local draft, listed from the working tree alone"',
    },
    {
      id: "keeps-the-local-copy-beside",
      statement:
        "a project flow with a file of the working tree the base lacks or holds otherwise, or one that names a script that differs, has a local copy, read with the skills of both, that names each file that differs and how",
      authority:
        'ADR-0218: "A project flow whose files in the working tree differ from the base, its YAML or a script it names, keeps its entry read at the base, and the entry carries a local copy: the files that differ"; ADR-0190: "resolved against the base\'s skills and the working tree\'s, and marked a local draft"; flow glossary: "a working-tree file missing from it or different makes a local copy"',
    },
  ],
  limits:
    "Files that differ only by a comment or by their format are out: the code reads them as the same flow, the ADR says a file that differs. A flow whose only change is a file taken out of the working tree has no local copy, as the glossary says and the ADR leaves open. A file with two problems at once is out, but two files of one name, and so are the inputs, routes, forks, agents and MCP servers a flow may be wrong on: the specs of their services hold them.",
  checkpoints: {
    offered: "offers-each-flow-once-with-its-problem",
    "local copies": "keeps-the-local-copy-beside",
  },
  histories: fc.record({
    actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 14 }),
  }),
  constructed: {
    "every file put, then taken away": {
      actions: [
        ...EVERY_ACTION,
        ...EVERY_ACTION.map((action) => ({ ...action, content: null })),
      ],
    },
    "a second file left in the working tree": {
      actions: [
        { ...pickedShip("base", ".yaml") },
        { ...pickedShip("tree", ".yaml") },
        { ...pickedShip("tree", ".yml") },
      ],
    },
  },
  model,
  driver: driverWith((flows) => flows),
  reach: {
    states: ["none", "launchable", "a problem", "a draft", "a local copy"],
    classify: (history) => {
      const flows = offered(history);
      return flows.length === 0
        ? ["none"]
        : [
            ...flows.flatMap((flow) => [
              flow.problem === null ? "launchable" : "a problem",
              ...(flow.draft ? ["a draft"] : []),
            ]),
            ...(localCopies(history).length === 0 ? [] : ["a local copy"]),
          ];
    },
  },
  calibrations: [
    {
      name: "a project flow that wins over a personal one",
      laws: ["offers-each-flow-once-with-its-problem"],
      driver: driverWith((flows) => flows.toReversed()),
    },
    {
      name: "a draft that does not say it is one",
      laws: ["offers-each-flow-once-with-its-problem"],
      driver: driverWith((flows) =>
        flows.map((place) => place.map((flow) => ({ ...flow, draft: false }))),
      ),
    },
    {
      name: "a changed script that makes no local copy",
      laws: ["keeps-the-local-copy-beside"],
      driver: driverWith((flows) => flows, new Map()),
    },
  ],
};

function pickedShip(place: Place, extension: Action["extension"]): Action {
  return { place, name: "ship", extension, content: "calls its own skill" };
}

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "no flow": null },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ actions }) => ({ actions }),
  admissible: null,
  state: {
    model: (history) =>
      Object.fromEntries(
        PLACES.map((place) => [place, filesOf(history, place)]),
      ),
    observed: (trace) => trace.map(({ value }) => value),
  },
});
