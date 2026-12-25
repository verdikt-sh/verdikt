import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

type History = readonly (readonly string[])[];

const PARTS = [
  ".verdikt",
  "tasks",
  "fix",
  "plan.md",
  "a b",
  "..",
  ".",
  "",
  "...",
  "..a",
  "a\\b",
  "a\0b",
  "\0",
];
const MAX_PARTS = 5;

const LAWS: Law[] = [
  {
    id: "never-leads-outside",
    statement:
      "a relative path is read without its empty and `.` parts, and refused when empty, absolute, or with a `..` or a NUL anywhere",
    authority:
      'ADR-0069: "refuses on the text: an empty path, an absolute one, a `..` at any place, a NUL"; worktree GLOSSARY "Worktree file"',
  },
  {
    id: "a-document-is-one-name",
    statement:
      "a document of a task folder is one name under it, and a name with a slash, a NUL, or that is empty, `.` or `..` is refused",
    authority:
      'ADR-0069: "a document name with a slash" is refused; worktree-path.domain-service.spec "is the file of that name in the task folder"',
  },
  {
    id: "knows-the-files-of-a-task-folder",
    statement:
      "only a path of exactly one name in one folder under `.verdikt/tasks` is a file of a task folder",
    authority:
      "worktree GLOSSARY, a task folder is a folder of `.verdikt/tasks`; worktree-path.domain-service.spec, the paths that name no file of a task folder",
  },
  {
    id: "an-absolute-path-is-kept-as-it-is",
    statement: "an absolute path is kept unchanged, unless it holds a NUL",
    authority: 'worktree-path.domain-service.spec "is kept as it is"',
  },
];

function isName(part: string): boolean {
  return !["", ".", ".."].includes(part) && !/[\0\\/]/u.test(part);
}

function safeOf(parts: readonly string[]): string | null {
  const kept = parts.filter((part) => part !== "" && part !== ".");
  const isRefused =
    kept.length === 0 ||
    (parts[0] === "" && parts.length > 1) ||
    parts.some((part) => part === ".." || part.includes("\0"));
  return isRefused ? null : kept.join("/");
}

function taskFileOf(
  parts: readonly string[],
): { slug: string; name: string } | null {
  const [folder, tasks, slug = "", name = "", ...deeper] = parts;
  return folder === ".verdikt" &&
    tasks === "tasks" &&
    deeper.length === 0 &&
    isName(slug) &&
    isName(name)
    ? { slug, name }
    : null;
}

function documentOf(name: string): string | null {
  return ["", ".", ".."].includes(name) || /[\0/]/u.test(name)
    ? null
    : `.verdikt/tasks/fix/${name}`;
}

function observationsOf(parts: readonly string[]): Observation[] {
  const path = parts.join("/");
  const name = JSON.stringify(path);
  const file = taskFileOf(parts);
  const isAbsolute = parts.length > 1 && parts[0] === "";
  return [
    { checkpoint: `safe ${name}`, value: safeOf(parts) },
    { checkpoint: `document ${name}`, value: documentOf(path) },
    {
      checkpoint: `task file ${name}`,
      value: { file, name: file?.name ?? null },
    },
    {
      checkpoint: `absolute ${name}`,
      value: isAbsolute && !path.includes("\0") ? path : null,
    },
  ];
}

type Rule = Pick<
  WorktreePathDomainService,
  "safe" | "document" | "taskFolderFileOf" | "taskFolderNameOf" | "absolute"
>;

function driverWith(rule: Rule): Driver<History> {
  return (inputs, observe) => {
    for (const parts of inputs) {
      const path = parts.join("/");
      const name = JSON.stringify(path);
      observe(`safe ${name}`, rule.safe(path));
      observe(`document ${name}`, rule.document({ slug: "fix", name: path }));
      observe(`task file ${name}`, {
        file: rule.taskFolderFileOf(path),
        name: rule.taskFolderNameOf(path),
      });
      observe(`absolute ${name}`, rule.absolute(path));
    }
  };
}

class ReadsOneLevelOfParents extends WorktreePathDomainService {
  public override safe(path: string): string | null {
    return path.startsWith("../")
      ? null
      : super.safe(path.replace("/../", "/"));
  }
}

class ReadsDeeperFiles extends WorktreePathDomainService {
  public override taskFolderFileOf(
    path: string,
  ): { slug: string; name: string } | null {
    return super.taskFolderFileOf(path.split("/").slice(0, 4).join("/"));
  }
}

class ReadsAnyDocument extends WorktreePathDomainService {
  public override document({
    slug,
    name,
  }: {
    slug: string;
    name: string;
  }): string | null {
    return this.safe(`${this.taskFolder(slug)}/${name}`);
  }
}

class CleansAbsolutePaths extends WorktreePathDomainService {
  public override absolute(path: string): string | null {
    return super.absolute(path.replaceAll("\0", ""));
  }
}

const EVERY_SHORT_PATH: string[][] = PARTS.flatMap((first) => [
  [first],
  ...PARTS.flatMap((second) => [
    [first, second],
    ...PARTS.map((third) => [first, second, third]),
  ]),
]);

const EVERY_TASK_PATH: string[][] = [
  [".verdikt", "tasks"],
  [".verdikt", "other"],
  ["src/aaaa", "bbbbb"],
].flatMap((folder) =>
  PARTS.flatMap((slug) =>
    PARTS.flatMap((name) => [
      [...folder, slug, name],
      [...folder, slug, name, "deeper"],
    ]),
  ),
);

const ORACLE: Oracle<History> = {
  name: "worktree path",
  owns: [
    "packages/core/src/modules/worktree/domain/services/worktree-path/worktree-path.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Only the text of a path is read: links are followed by the disk adapter. Paths are POSIX ones. The folders already taken are left to the spec.",
  checkpoints: {
    "safe *": "never-leads-outside",
    "document *": "a-document-is-one-name",
    "task file *": "knows-the-files-of-a-task-folder",
    "absolute *": "an-absolute-path-is-kept-as-it-is",
  },
  histories: fc
    .array(
      fc.oneof(
        fc.constantFrom(...PARTS),
        fc.string().map((text) => text.replaceAll("/", "")),
      ),
      { minLength: 1, maxLength: MAX_PARTS },
    )
    .map((parts) => [parts]),
  constructed: {
    "every path of three parts": EVERY_SHORT_PATH,
    "every path around a task folder": EVERY_TASK_PATH.map((parts) =>
      parts.join("/").split("/"),
    ),
  },
  model: (inputs) => inputs.flatMap((parts) => observationsOf(parts)),
  driver: driverWith(new WorktreePathDomainService()),
  reach: {
    states: ["safe", "refused", "a file of a task folder"],
    classify: (inputs) =>
      inputs.flatMap((parts) => [
        safeOf(parts) === null ? "refused" : "safe",
        ...(taskFileOf(parts) === null ? [] : ["a file of a task folder"]),
      ]),
  },
  calibrations: [
    {
      name: "a `..` seen only at the start",
      laws: ["never-leads-outside"],
      driver: driverWith(new ReadsOneLevelOfParents()),
    },
    {
      name: "a document name that may hold a slash",
      laws: ["a-document-is-one-name"],
      driver: driverWith(new ReadsAnyDocument()),
    },
    {
      name: "a file of a folder inside a task folder",
      laws: ["knows-the-files-of-a-task-folder"],
      driver: driverWith(new ReadsDeeperFiles()),
    },
    {
      name: "an absolute path cleaned of its NUL",
      laws: ["an-absolute-path-is-kept-as-it-is"],
      driver: driverWith(new CleansAbsolutePaths()),
    },
  ],
};

oracleSuite(ORACLE);
