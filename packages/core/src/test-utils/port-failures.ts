import { DatabaseDiskFullException } from "@repo/core/libs/exceptions/exception";
import type { GitPort } from "@repo/core/modules/git/adapters/git/git.port";
import type { ScriptDiskPort } from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import {
  type SecretStorePort,
  UNREADABLE,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import type { WorktreeDiskPort } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import type { Failure } from "@repo/core/test-utils/port-faults";
import { PORT_PARTS } from "@repo/core/test-utils/port-methods";

type Answer<Method> = Method extends (
  ...args: never[]
) => Promise<infer Answered>
  ? Answered
  : never;

type Answers<Port> = {
  [Method in keyof Port]?: readonly Answer<Port[Method]>[];
};

const UNREACHABLE = { ok: false, failure: "unreachable" } as const;
const UNAUTHORIZED = { ok: false, failure: "unauthorized" } as const;

const GIT: Answers<GitPort> = {
  locate: [null],
  version: [null],
  findRepository: [null],
  defaultBase: [null],
  branches: [[]],
  addWorktree: ["branch-unavailable", "path-taken", "timed-out", "unknown"],
  worktrees: [null],
  lockWorktree: [false],
  unlockWorktree: [false],
  removeWorktree: ["locked", "timed-out", "failed"],
  branchPlace: [null],
  head: [null],
  baseRef: [null],
  treeFiles: [null],
  fetch: ["failed", "unheard"],
};

const WORKTREE_DISK: Answers<WorktreeDiskPort> = {
  presence: ["unknown"],
  realPath: [null],
  resolveFolder: [null],
  removalFacts: [
    {
      real: null,
      worktreesFolder: null,
      repoRoot: null,
      folder: null,
      sameDevice: null,
    },
  ],
  keepDocuments: [
    { kept: [], skipped: [{ path: "plan.md", reason: "unreadable" }] },
  ],
  putBackDocuments: [
    {
      putBack: [],
      alreadyThere: [],
      failed: [{ path: "plan.md", reason: "unwritable" }],
    },
  ],
};

const SCRIPT_DISK: Answers<ScriptDiskPort> = {
  read: [{ kind: "unreadable", reason: "unreadable" }],
};

const SECRET_STORE: Answers<SecretStorePort> = {
  read: [UNREADABLE],
  write: [false],
  canKeep: [false],
};

const SERVER_API: Answers<ServerApiPort> = {
  compatibility: [UNREACHABLE],
  me: [UNREACHABLE, UNAUTHORIZED],
  signOut: [UNREACHABLE, UNAUTHORIZED],
  listMemberDirectory: [UNREACHABLE, UNAUTHORIZED],
};

const SERVER_PART_ANSWERS = [...(PORT_PARTS.get("SERVER_API") ?? [])].flatMap(
  ([part, methods]) =>
    methods.map((method): [string, readonly unknown[]] => [
      `SERVER_API.${part}.${method}`,
      [UNREACHABLE, UNAUTHORIZED],
    ]),
);

const ANSWERS = new Map<string, readonly unknown[]>([
  ...SERVER_PART_ANSWERS,
  ...Object.entries({
    GIT,
    WORKTREE_DISK,
    SCRIPT_DISK,
    SECRET_STORE,
    SERVER_API,
  }).flatMap(([port, methods]) =>
    Object.entries<readonly unknown[]>(methods).map(
      ([method, answers]): [string, readonly unknown[]] => [
        `${port}.${method}`,
        answers,
      ],
    ),
  ),
]);

const ONLY_ANSWERS: ReadonlySet<string> = new Set([
  "GIT",
  "SCRIPT_DISK",
  "SERVER_API",
]);

function ioError(): Error {
  return Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
}

function databaseFailure(statement: string): Failure {
  return statement.startsWith("select")
    ? {
        name: "cannot be read",
        verdict: {
          kind: "reject",
          error: Object.assign(new Error("disk I/O error"), {
            code: "SQLITE_IOERR",
          }),
        },
      }
    : {
        name: "disk full",
        verdict: {
          kind: "reject",
          error: new DatabaseDiskFullException(
            "the disk holding the database is full",
          ),
        },
      };
}

export const SERVER_LINK = "SERVER_LINK";

function linkFailures(): readonly Failure[] {
  return [
    {
      name: "unreachable",
      verdict: {
        kind: "reject",
        error: new ServerUnreachableException("down"),
      },
    },
    {
      name: "answer lost",
      verdict: {
        kind: "run-then-reject",
        error: new ServerUnreachableException("the answer was lost"),
      },
    },
  ];
}

export function portFailures(name: string): readonly Failure[] {
  const [port = "", method = ""] = name.split(".");
  if (port === "DATABASE") return [databaseFailure(method)];
  if (port === SERVER_LINK) return linkFailures();
  const answers = (ANSWERS.get(name) ?? []).map((value): Failure => ({
    name: `answers ${JSON.stringify(value)}`,
    verdict: { kind: "answer", value },
  }));
  return ONLY_ANSWERS.has(port)
    ? answers
    : [
        ...answers,
        { name: "rejects", verdict: { kind: "reject", error: ioError() } },
      ];
}
