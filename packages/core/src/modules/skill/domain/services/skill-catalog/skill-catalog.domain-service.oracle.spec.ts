import {
  SkillCatalogDomainService,
  type SkillSources,
} from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import type {
  Skill,
  SkillFile,
} from "@repo/core/modules/skill/domain/skill/skill.types";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface File {
  folder: string;
  name: string | null;
  description: string | null;
  invocable: string | null;
  body: string;
}

interface Input {
  project: File[];
  personal: File[];
}

type History = readonly Input[];

const LAWS: Law[] = [
  {
    id: "offers-each-name-once",
    statement:
      "each skill is offered once under its name, the personal one over the project one, those of the repo first, then the personal ones, each by name",
    authority:
      'ADR-0047: "a personal skill wins over a project skill of the same name"; skill-catalog.domain-service.spec "lets the last folder by name win when two folders of one source give the same name, whatever order they come in", "lists the repo\'s skills first, then the personal ones, each by name"',
  },
  {
    id: "describes-each-skill",
    statement:
      "a skill is described by its description, else by the first line of its body, cut at 1,536 characters, else by nothing",
    authority:
      'ADR-0047: "a field it cannot read falls back to the folder\'s name or the body\'s first line"; skill-catalog.domain-service.spec "cuts a description at 1,536 characters"',
  },
  {
    id: "names-every-skill-called",
    statement:
      "the names of a source's files count the skills the user cannot invoke too, since an agent can still call them",
    authority:
      'skill GLOSSARY: "the skills `user-invocable: false` leaves out of the list included since an agent may still call them"',
  },
];

function nameOf({ folder, name }: File): string | null {
  const own = (name ?? "").trim();
  const chosen = own === "" ? folder : own;
  return chosen.length <= 64 && !/[\s\p{Cc}]/u.test(chosen) ? chosen : null;
}

function descriptionOf({ description, body }: File): string | null {
  const own = (description ?? "").trim();
  const first = body
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  const text = own === "" ? (first ?? null) : own;
  return text === null ? null : text.slice(0, 1536);
}

function isOffered(file: File): boolean {
  return (
    nameOf(file) !== null &&
    (file.invocable ?? "").trim().toLowerCase() !== "false"
  );
}

function winnersOf(files: readonly File[]): Map<string, File> {
  const winners = new Map<string, File>();
  for (const file of files.filter((one) => isOffered(one))) {
    const name = nameOf(file) ?? "";
    const held = winners.get(name) ?? null;
    if (held === null || file.folder > held.folder) winners.set(name, file);
  }
  return winners;
}

function listedOf({ project, personal }: Input): Skill[] {
  const own = winnersOf(personal);
  const shared = [...winnersOf(project)].filter(([name]) => !own.has(name));
  return [...sorted(shared), ...sorted([...own])];
}

function sorted(winners: readonly [string, File][]): Skill[] {
  return winners
    .map(([name, file]) => ({ name, description: descriptionOf(file) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
}

function observationsOf(input: Input, listed: readonly Skill[]): Observation[] {
  const name = JSON.stringify(input).slice(0, 300);
  return [
    {
      checkpoint: `offered ${name}`,
      value: listed.map((skill) => skill.name),
    },
    {
      checkpoint: `described ${name}`,
      value: listed.map((skill) => skill.description),
    },
  ];
}

function textOf({ name, description, invocable, body }: File): string {
  const fields = [
    ...(name === null ? [] : [`name: "${name}"`]),
    ...(description === null ? [] : [`description: "${description}"`]),
    ...(invocable === null ? [] : [`user-invocable: ${invocable}`]),
  ];
  return fields.length === 0
    ? body
    : ["---", ...fields, "---", body].join("\n");
}

function filesOf(files: readonly File[]): SkillFile[] {
  return files.map((file) => ({ folder: file.folder, text: textOf(file) }));
}

type Listed = (sources: SkillSources) => Skill[];
type NamesOf = (files: readonly SkillFile[]) => string[];

const catalog = new SkillCatalogDomainService();
const LISTED: Listed = (sources) => catalog.listed(sources);
const NAMES_OF: NamesOf = (files) => catalog.namesOf(files);

function driverWith(listed: Listed, namesOf: NamesOf): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const { project, personal } = input;
      const skills = listed({
        project: filesOf(project),
        personal: filesOf(personal),
      });
      for (const { checkpoint, value } of observationsOf(input, skills)) {
        observe(checkpoint, value);
      }
      observe("called", namesOf(filesOf(project)));
    }
  };
}

const PLAIN: File = {
  folder: "review",
  name: null,
  description: null,
  invocable: null,
  body: "",
};
const NAMES = [
  null,
  "",
  "  ",
  "review",
  " ship ",
  "Ship",
  "a.b:c",
  "two words",
  "n".repeat(64),
  "n".repeat(65),
];
const DESCRIPTIONS = [
  null,
  "",
  " ",
  " Reviews a branch ",
  "d".repeat(1536),
  "d".repeat(1537),
];
const BODIES = ["", "\n  \n", "\n # Title \nmore", "b".repeat(1600)];
const INVOCABLE = [null, "true", "false", "False", " false "];

const EVERY_FILE: Input[] = NAMES.flatMap((name) =>
  DESCRIPTIONS.flatMap((description) =>
    BODIES.flatMap((body) =>
      INVOCABLE.map((invocable) => ({
        project: [{ ...PLAIN, name, description, body, invocable }],
        personal: [],
      })),
    ),
  ),
);

function described(file: Partial<File>): File {
  return { ...PLAIN, ...file };
}

const EVERY_CLASH: Input[] = [
  {
    project: [described({ description: "Project" })],
    personal: [described({ description: "Personal" })],
  },
  {
    project: [
      described({ folder: "b", name: "same", description: "From b" }),
      described({ folder: "a", name: "same", description: "From a" }),
    ],
    personal: [
      described({ folder: "a", name: "same", description: "From a" }),
      described({ folder: "b", name: "same", description: "From b" }),
      described({ folder: "c", name: "same", invocable: "false" }),
    ],
  },
  {
    project: [described({ description: "Project" })],
    personal: [described({ invocable: "false" })],
  },
  {
    project: [described({ folder: "zebra" }), described({ folder: "Apple" })],
    personal: [described({ folder: "n\u0007" })],
  },
];

const file: fc.Arbitrary<File> = fc.record({
  folder: fc.constantFrom("a", "b", "review", "Ship", "z-last"),
  name: fc.constantFrom(...NAMES),
  description: fc.constantFrom(...DESCRIPTIONS),
  invocable: fc.constantFrom(...INVOCABLE),
  body: fc.constantFrom(...BODIES),
});
const files = fc.uniqueArray(file, {
  maxLength: 5,
  selector: ({ folder }) => folder,
});

const ORACLE: Oracle<History> = {
  name: "skill catalog",
  owns: [
    "packages/core/src/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Folders of one source have different names, as on a disk. How a frontmatter is read has its own oracle. The order of the names is the English one.",
  checkpoints: {
    "offered *": "offers-each-name-once",
    "described *": "describes-each-skill",
    called: "names-every-skill-called",
  },
  histories: fc
    .record({
      project: files,
      personal: files,
    })
    .map((input) => [input]),
  constructed: {
    "every chosen file": EVERY_FILE,
    "every chosen clash": EVERY_CLASH,
  },
  model: (inputs) =>
    inputs.flatMap((input) => [
      ...observationsOf(input, listedOf(input)),
      {
        checkpoint: "called",
        value: input.project
          .map((one) => nameOf(one))
          .filter((name) => name !== null),
      },
    ]),
  driver: driverWith(LISTED, NAMES_OF),
  reach: {
    states: ["offered", "refused by its name", "not for the user"],
    classify: (inputs) =>
      inputs
        .flatMap(({ project, personal }) => [...project, ...personal])
        .map((one) => {
          if (nameOf(one) === null) return "refused by its name";
          return isOffered(one) ? "offered" : "not for the user";
        }),
  },
  calibrations: [
    {
      name: "a project skill that wins over a personal one",
      laws: ["offers-each-name-once"],
      driver: driverWith(
        ({ project, personal }) =>
          LISTED({ project: [...personal, ...project], personal: [] }).slice(1),
        NAMES_OF,
      ),
    },
    {
      name: "a skill without a description described by nothing",
      laws: ["describes-each-skill"],
      driver: driverWith(
        (sources) =>
          LISTED(sources).map((skill) => ({ ...skill, description: null })),
        NAMES_OF,
      ),
    },
    {
      name: "the names of the skills offered only",
      laws: ["names-every-skill-called"],
      driver: driverWith(LISTED, (project) =>
        LISTED({ project, personal: [] }).map(({ name }) => name),
      ),
    },
  ],
};

oracleSuite(ORACLE);
