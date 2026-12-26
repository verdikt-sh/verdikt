import { ExportManifestDomainService } from "@repo/core/modules/export/domain/services/export-manifest/export-manifest.domain-service";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "task"; title: string; slug: string }
  | { kind: "document"; path: string; name: string };

interface History {
  actions: readonly Action[];
}

const TASK_FOLDER = ".verdikt/tasks/plan/";
const LONGEST = 60;

const TITLES: Readonly<Record<string, string>> = {
  "Fix it": "fix-it",
  "fix IT?": "fix-it",
  "Fix it 2": "fix-it-2",
  "  Écrire: le café! ": "ecrire-le-cafe",
  "": "task",
  日本語: "task",
  Task: "task",
  [`${"a".repeat(LONGEST - 1)} tail`]: "a".repeat(LONGEST - 1),
  ["b".repeat(LONGEST + 1)]: "b".repeat(LONGEST),
};

const DOCUMENTS: Readonly<Record<string, string>> = {
  [`${TASK_FOLDER}plan.md`]: "plan.md",
  [`${TASK_FOLDER}Plan.md`]: "Plan.md",
  [`${TASK_FOLDER}plan-2.md`]: "plan-2.md",
  [`${TASK_FOLDER}README`]: "README",
  [`${TASK_FOLDER}notes.old.md`]: "notes.old.md",
  "plan.md": "plan.md",
  "docs/plan.md": "docs/plan.md",
  "Docs/plan.md": "Docs/plan.md",
  "docs.d/readme": "docs.d/readme",
  "DOCS.d/readme": "DOCS.d/readme",
  "docs/.env": "docs/.env",
  "Docs/.env": "Docs/.env",
};

const EVERY_ACTION: Action[] = [
  ...Object.entries(TITLES).map(([title, slug]) => ({
    kind: "task" as const,
    title,
    slug,
  })),
  ...Object.entries(DOCUMENTS).map(([path, name]) => ({
    kind: "document" as const,
    path,
    name,
  })),
];

function numbered(name: string, copy: number): string {
  if (copy === 1) return name;
  const [, folder = "", file = ""] = /^(.*\/)?([^/]*)$/u.exec(name) ?? [];
  const [, stem = file, extension = ""] = /^(.+)(\.[^.]*)$/u.exec(file) ?? [];
  return `${folder}${stem}-${String(copy)}${extension}`;
}

function namesOf(asked: readonly string[]): string[] {
  const given: string[] = [];
  for (const name of asked) {
    const isTaken = (candidate: string): boolean =>
      given.some((other) => other.toLowerCase() === candidate.toLowerCase());
    let copy = 1;
    while (isTaken(numbered(name, copy))) copy += 1;
    given.push(numbered(name, copy));
  }
  return given;
}

function isFree(asked: readonly string[]): boolean {
  return namesOf(asked).every((name, index) => name === asked[index]);
}

interface Asked {
  titles: { title: string; slug: string }[];
  documents: { path: string; name: string }[];
}

function askedOf({ actions }: History): Asked {
  const paths = new Map<string, string>();
  const titles: Asked["titles"] = [];
  for (const action of actions) {
    if (action.kind === "task") titles.push(action);
    else if (!paths.has(action.path)) paths.set(action.path, action.name);
  }
  return {
    titles,
    documents: [...paths].map(([path, name]) => ({ path, name })),
  };
}

function model(history: History): Observation[] {
  const { titles, documents } = askedOf(history);
  const files = namesOf(documents.map(({ name }) => name));
  return [
    { checkpoint: "folders", value: namesOf(titles.map(({ slug }) => slug)) },
    {
      checkpoint: "files",
      value: documents.map(({ path }, index) => [path, files[index]]),
    },
  ];
}

function taskFolderNameOf(path: string): string | null {
  return path.startsWith(TASK_FOLDER) ? path.slice(TASK_FOLDER.length) : null;
}

function driverWith(names: ExportNameDomainService): Driver<History> {
  const manifests = new ExportManifestDomainService(names);
  return ({ actions }, observe) => {
    const tasks = actions.filter((action) => action.kind === "task");
    const paths = actions
      .filter((action) => action.kind === "document")
      .map(({ path }) => path);
    observe(
      "folders",
      manifests.folders(tasks).map(({ folder }) => folder),
    );
    observe("files", [...manifests.files(paths, taskFolderNameOf)]);
  };
}

class TellsCaseApart extends ExportNameDomainService {
  public override freeName(name: string, taken: Set<string>): string {
    let free = name;
    for (let copy = 2; taken.has(free); copy += 1) {
      free = this.copyOf(name, copy);
    }
    taken.add(free);
    return free;
  }
}

class NumbersAfterTheExtension extends ExportNameDomainService {
  public override copyOf(name: string, copy: number): string {
    return `${name}-${String(copy)}`;
  }
}

const ORACLE: Oracle<History> = {
  name: "export names",
  owns: [
    "packages/core/src/modules/export/domain/services/export-manifest/export-manifest.domain-service.ts",
    "packages/core/src/modules/export/domain/services/export-name/export-name.domain-service.ts",
  ],
  laws: [
    {
      id: "a-folder-per-task",
      statement:
        "each task has a folder of its own, a slug of its title of 60 letters, digits and dashes at most, `task` when nothing of the title is left, with -2, -3 on a clash whatever the case",
      authority:
        'ADR-0103: "name a folder per task by a readable slug of its title, `-2` and `-3` on a clash (one rule for folders, files and the zip itself)"; export-manifest.spec "adds -2, -3 to titles that give the same slug and names an empty one task", "cuts a long title without leaving a dash at the end"',
    },
    {
      id: "a-file-per-document",
      statement:
        "each document has one file of its own, by its bare name from the task folder and by its path otherwise, numbered before its extension on a clash whatever the case",
      authority:
        'ADR-0103: "lays the task folder\'s documents flat and keeps the path of an added one"; export-name.spec "takes the first copy no other name holds, whatever its case", "names copy $copy of $name $expected"',
    },
  ],
  limits:
    "Names alone: the manifest's details, the bytes and the zip are the service's specs. Two names that differ only by their Unicode form are left out.",
  checkpoints: {
    folders: "a-folder-per-task",
    files: "a-file-per-document",
  },
  histories: fc.record({
    actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 12 }),
  }),
  constructed: {
    "every title and document, twice": {
      actions: [...EVERY_ACTION, ...EVERY_ACTION.toReversed()],
    },
  },
  model,
  driver: driverWith(new ExportNameDomainService()),
  reach: {
    states: ["nothing", "a folder clash", "a file clash", "a document twice"],
    classify: (history) => {
      const { titles, documents } = askedOf(history);
      return [
        ...(history.actions.length === 0 ? ["nothing"] : []),
        ...(isFree(titles.map(({ slug }) => slug)) ? [] : ["a folder clash"]),
        ...(isFree(documents.map(({ name }) => name)) ? [] : ["a file clash"]),
        ...(titles.length + documents.length < history.actions.length
          ? ["a document twice"]
          : []),
      ];
    },
  },
  calibrations: [
    {
      name: "names told apart by their case",
      laws: ["a-file-per-document"],
      driver: driverWith(new TellsCaseApart()),
    },
    {
      name: "a number after the extension",
      laws: ["a-file-per-document"],
      driver: driverWith(new NumbersAfterTheExtension()),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "nothing to export": null },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ actions }) => ({ actions }),
  admissible: null,
  state: null,
});
