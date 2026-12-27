import {
  KEEP_RULES,
  STEP_WORKSPACES,
  type StepWorkspace,
  budgetSchema,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { z } from "zod";

const OUTSIDE_PATH = /^(?:[/\\]|[A-Za-z]:)|(?:^|[/\\])\.\.(?:[/\\]|$)/u;

export const keepSchema = z
  .enum(KEEP_RULES, "keep: is artifacts or none")
  .nullable()
  .default(null);

const FOREACH_EMPTY = "a foreach: list is not empty";

const FOREACH_KIND_PROBLEM = "a foreach: list is text or a list";

const FOREACH_ITEM_PROBLEM = "a foreach: item is text or a set of fields";

const foreachItem = z.union([
  z.string().trim().min(1),
  z.number(),
  z.boolean(),
  z.record(z.string(), z.json()),
]);

function writtenList(
  items: readonly unknown[],
  context: z.RefinementCtx,
): string {
  const read = items.map((item) => foreachItem.safeParse(item));
  const refused = read.findIndex(({ success }) => !success);
  if (refused !== -1) {
    context.addIssue({
      code: "custom",
      message: FOREACH_ITEM_PROBLEM,
      path: [refused],
    });
  }
  return JSON.stringify(read.map(({ data }) => data));
}

const foreachList = z
  .unknown()
  .transform((written, context): string | null => {
    if (written === null) {
      return null;
    }
    const empty =
      typeof written === "string"
        ? written.trim() === ""
        : Array.isArray(written) && written.length === 0;
    if (empty) {
      context.addIssue({ code: "custom", message: FOREACH_EMPTY });
      return z.NEVER;
    }
    if (typeof written === "string") {
      return written.trim();
    }
    if (Array.isArray(written)) {
      return writtenList(written, context);
    }
    context.addIssue({ code: "custom", message: FOREACH_KIND_PROBLEM });
    return z.NEVER;
  })
  .default(null);

export const foreachSchema = {
  keep: keepSchema,
  budget: budgetSchema.nullable().default(null),
  state: z
    .array(
      z
        .string("a state: path is text")
        .trim()
        .min(1, "a state: path is not empty")
        .refine(
          (path) => !OUTSIDE_PATH.test(path),
          "a state: path is relative and stays inside the worktree",
        ),
      "state: is a list of paths",
    )
    .default([]),
  foreach: foreachList,
  max_parallel: z.number("max_parallel: is a number").nullable().default(null),
  workspace: z
    .enum(STEP_WORKSPACES, "workspace: is shared or own")
    .default("shared"),
};

const MAX_PARALLEL_KEY = "max_parallel";

const MAX_PARALLEL_PROBLEM =
  "max_parallel: is 1: the items of a foreach: step run one after the other";

const MAX_PARALLEL_ALONE_PROBLEM = "max_parallel: goes with a foreach: list";

export const WORKSPACE_KEY = "workspace";

const OWN_ALONE_PROBLEM =
  "workspace: own gives each item of a foreach: list its own worktree, so it goes with a foreach: list";

const OWN_PARALLEL_PROBLEM =
  "workspace: own runs every item at once, each in its own worktree, so the step has no max_parallel:";

const OWN_SESSION_PROBLEM =
  "workspace: own starts each item in a new worktree, so its session: is new";

export function noWorkspaceProblem(kind: "flow" | "workflow" | "tool"): string {
  return `a ${kind}: step plays its items one after the other in the task's worktree, so it takes no workspace:`;
}

export interface ForeachKeys {
  foreach: string | null;
  max_parallel: number | null;
  workspace: StepWorkspace;
}

function ownProblem(data: ForeachKeys & { session: string }): string | null {
  if (data.workspace === "shared") {
    return null;
  }
  return data.foreach === null
    ? OWN_ALONE_PROBLEM
    : data.max_parallel !== null
      ? OWN_PARALLEL_PROBLEM
      : data.session === "new"
        ? null
        : OWN_SESSION_PROBLEM;
}

export function foreachPicked<T extends ForeachKeys>(
  data: T,
  context: z.RefinementCtx,
): Omit<T, "max_parallel"> {
  const own = ownProblem({
    ...data,
    session: "session" in data ? String(data.session) : "new",
  });
  if (own !== null) {
    context.addIssue({ code: "custom", message: own, path: [WORKSPACE_KEY] });
    return data;
  }
  const { max_parallel: maxParallel, ...picked } = data;
  const problem =
    maxParallel === null
      ? null
      : picked.foreach === null
        ? MAX_PARALLEL_ALONE_PROBLEM
        : maxParallel === 1
          ? null
          : MAX_PARALLEL_PROBLEM;
  if (problem !== null) {
    context.addIssue({
      code: "custom",
      message: problem,
      path: [MAX_PARALLEL_KEY],
    });
  }
  return picked;
}
