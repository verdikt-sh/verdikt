import {
  type BranchName,
  BranchNameDomainService,
  type BranchNameInput,
} from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Input {
  userName: string | null;
  osUserName: string | null;
  words: string[];
  before: string;
  separator: string;
  branches: string[];
  folders: string[];
}

type History = readonly Input[];

const LONGEST = 40;
const FALLBACK = "task";
const TEXTS: Record<string, string> = {
  fix: "fix",
  Fix: "fix",
  API: "api",
  a: "a",
  "2nd": "2nd",
  Élodie: "elodie",
  crème: "creme",
  ﬁle: "file",
  "#12": "12",
  李: "",
  "--": "",
  "😀": "",
  [`w${"k".repeat(36)}`]: `w${"k".repeat(36)}`,
  [`w${"x".repeat(37)}`]: `w${"x".repeat(37)}`,
  [`w${"y".repeat(38)}`]: `w${"y".repeat(38)}`,
  [`w${"z".repeat(39)}`]: `w${"z".repeat(39)}`,
  ["v".repeat(41)]: "v".repeat(41),
  ["u".repeat(60)]: "u".repeat(60),
};
const WORDS = Object.keys(TEXTS);

const LAWS: Law[] = [
  {
    id: "starts-with-the-first-name",
    statement:
      "the first name is the first word of the git name, else the name on this device, else task, in lowercase ASCII",
    authority:
      'worktree GLOSSARY "First name": "taken from their git name in the repo or else from their name on this device"; branch-name.domain-service.spec "falls back to the name on this device, then to task"',
  },
  {
    id: "is-short-and-whole",
    statement:
      "the slug holds the whole words of the title's first line that fit in 40 characters, a first word too long being cut there",
    authority:
      'worktree GLOSSARY "Slug": "The short form of a task\'s title"; branch-name.domain-service.spec "cuts at 40 characters on a word", "never cuts a word in two when the title has another break" and "cuts a single long word at 40 characters"',
  },
  {
    id: "is-free",
    statement:
      "the name is the first free one, bare then numbered from 2, that no branch or folder takes in any case nor any branch path blocks",
    authority:
      'worktree GLOSSARY "Branch name": "unique in the repo"; branch-name.domain-service.spec "adds -2 when the folder exists, and -3 when -2 is taken too" and "steps over a branch that a branch of the same path would clash with"',
  },
];

function plainOf(name: string | null): string {
  return (name ?? "")
    .split("-")
    .map((word) => TEXTS[word] ?? word.toLowerCase())
    .filter((word) => word !== "")
    .join("-");
}

function firstNameOf({ userName, osUserName }: Input): string {
  const [first = ""] = (userName ?? "").trim().split(" ");
  return plainOf(first) || plainOf(osUserName) || FALLBACK;
}

function slugOf({ words }: Input): string {
  const plain = words
    .map((word) => TEXTS[word] ?? "")
    .filter((word) => word !== "");
  const [first = FALLBACK, ...others] = plain;
  let slug = first.slice(0, LONGEST);
  for (const word of others) {
    const longer = `${slug}-${word}`;
    if (first.length > LONGEST || longer.length > LONGEST) break;
    slug = longer;
  }
  return slug;
}

function isFree(input: Input, slug: string): boolean {
  const branch = `${firstNameOf(input)}/${slug}`;
  return (
    !input.folders.some((folder) => folder.toLowerCase() === slug) &&
    !input.branches.some((one) => {
      const taken = one.toLowerCase();
      return (
        taken === branch ||
        taken.startsWith(`${branch}/`) ||
        branch.startsWith(`${taken}/`)
      );
    })
  );
}

function expectedOf(input: Input): { slug: string; number: number } {
  const slug = slugOf(input);
  let number = 1;
  while (!isFree(input, number === 1 ? slug : `${slug}-${number}`)) number += 1;
  return { slug, number };
}

function isPossible(input: Input): boolean {
  const firstName = firstNameOf(input);
  return !input.branches.some((one) => one.toLowerCase() === firstName);
}

function observationsOf(input: Input): Observation[] {
  const { slug, number } = expectedOf(input);
  const firstName = firstNameOf(input);
  const name = JSON.stringify(input);
  const whole = number === 1 ? slug : `${slug}-${number}`;
  return [
    { checkpoint: `first name ${name}`, value: firstName },
    { checkpoint: `slug ${name}`, value: slug },
    {
      checkpoint: `free name ${name}`,
      value: { branch: `${firstName}/${whole}`, slug: whole },
    },
  ];
}

const names = new BranchNameDomainService();

function driverWith(
  nameOf: (input: BranchNameInput) => BranchName,
): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const { userName, osUserName, branches, folders } = input;
      const title = `${input.before}${input.words.join(input.separator)}\nmore below`;
      const asked = { userName, osUserName, title };
      const name = JSON.stringify(input);
      observe(`first name ${name}`, names.firstName(asked));
      observe(
        `slug ${name}`,
        nameOf({ ...asked, taken: { branches: [], folders: [] } }).slug,
      );
      observe(
        `free name ${name}`,
        nameOf({ ...asked, taken: { branches, folders } }),
      );
    }
  };
}

const BASE: Input = {
  userName: "Ada Lovelace",
  osUserName: "ada-mac",
  words: ["Fix"],
  before: "",
  separator: " ",
  branches: [],
  folders: [],
};

const LONG_WORDS = WORDS.filter((word) => word.length > 30);

const EVERY_TITLE: Input[] = [
  ...WORDS.map((word) => [word]),
  ...LONG_WORDS.flatMap((word) => [
    [word, "a"],
    ["a", word],
    ["a", word, "fix"],
    [word, "fix"],
    [word, "a", "a"],
    ["--", word, "--"],
  ]),
].map((words) => ({ ...BASE, words }));

const EVERY_NAME: Input[] = [
  "Ada Lovelace",
  "  Élodie-2nd Durand",
  "李 Ada",
  "  ",
  "",
  null,
].flatMap((userName) =>
  ["Jdoe", "李", "", null].map((osUserName) => ({
    ...BASE,
    userName,
    osUserName,
  })),
);

const EVERY_TAKEN: Input[] = [
  { branches: ["Ada/Fix"], folders: [] },
  { branches: [], folders: ["FIX"] },
  { branches: ["ada/fix", "ada/fix-3"], folders: ["fix-2"] },
  { branches: ["ada/fix/old", "ada/fix-2/old"], folders: [] },
  { branches: ["ada/fixes", "main", "ad"], folders: ["fixes"] },
  { branches: ["ada/fix-2"], folders: ["fix-3"] },
  {
    branches: Array.from({ length: 120 }, (_one, index) => `ada/fix-${index}`),
    folders: ["fix"],
  },
].map((taken) => ({ ...BASE, ...taken }));

const taken = fc.constantFrom("fix", "Fix-2", "fix-3", "task", "a", "fix-a");

const ORACLE: Oracle<History> = {
  name: "branch name",
  owns: [
    "packages/core/src/modules/worktree/domain/services/branch-name/branch-name.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Words come from a table that gives the ASCII form of each. A branch named after the first name alone blocks every name, and is left to the spec that says when the rule gives up.",
  checkpoints: {
    "first name *": "starts-with-the-first-name",
    "slug *": "is-short-and-whole",
    "free name *": "is-free",
  },
  histories: fc
    .record({
      userName: fc.constantFrom("Ada Lovelace", "Élodie", "李", null),
      osUserName: fc.constantFrom("jdoe", null),
      words: fc.array(fc.constantFrom(...WORDS), { maxLength: 8 }),
      before: fc.constantFrom("", "\n", " \n\n", "¿"),
      separator: fc.constantFrom(" ", " - ", "/", ": ", "\t"),
      branches: fc.array(
        fc
          .tuple(fc.constantFrom("ada/", "Task/", "jdoe/", "bob/"), taken)
          .map((parts) => parts.join("")),
        { maxLength: 5 },
      ),
      folders: fc.array(taken, { maxLength: 4 }),
    })
    .filter((input) => input.words.some((word) => word.trim() !== ""))
    .filter((input) => isPossible(input))
    .map((input) => [input]),
  constructed: {
    "every chosen title": EVERY_TITLE,
    "every chosen name": EVERY_NAME,
    "every chosen clash": EVERY_TAKEN,
  },
  model: (inputs) => inputs.flatMap((input) => observationsOf(input)),
  driver: driverWith((input) => names.name(input)),
  reach: {
    states: ["free at once", "numbered", "cut", "nothing left of the title"],
    classify: (inputs) =>
      inputs.flatMap((input) => {
        const words = input.words.map((word) => TEXTS[word] ?? "").join("-");
        return [
          expectedOf(input).number === 1 ? "free at once" : "numbered",
          ...(words.length > LONGEST ? ["cut"] : []),
          ...(words === "" ? ["nothing left of the title"] : []),
        ];
      }),
  },
  calibrations: [
    {
      name: "a slug cut in the middle of a word",
      laws: ["is-short-and-whole"],
      driver: driverWith((input) => {
        const slug = plainOf(
          input.title.split("\n")[0]?.replaceAll(" ", "-") ?? "",
        );
        return names.name({ ...input, title: slug.slice(0, LONGEST) });
      }),
    },
    {
      name: "a name that ignores the folders",
      laws: ["is-free"],
      driver: driverWith((input) =>
        names.name({ ...input, taken: { ...input.taken, folders: [] } }),
      ),
    },
  ],
};

oracleSuite(ORACLE);
