import {
  foreachPicked,
  foreachSchema,
  noWorkspaceProblem,
  WORKSPACE_KEY,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-foreach.schema";
import {
  notifyOf,
  notifySchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-notify.schema";
import {
  routeOf,
  routeSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  addIssueOf,
  confirmProblem,
  stepIdSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-step-parts.schema";
import { SECRETS_KEY } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { GivenValues } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import { z } from "zod";

export const TOOL_KEY = "tool";

export const TOOLS_KEY = "tools";

export const WITH_KEY = "with";

const REFERENCE_START = "${{";

const FOLDER_END = /\/$/u;

const NO_VALUES: GivenValues = { kind: "named", values: {} };

const WITH_PROBLEM =
  "with: is a map of the tool's inputs to values, or a list of arguments";

const WITH_VALUE_PROBLEM =
  "each input of with: takes text, a number, true or false, or a list of them";

const valueSchema = z
  .union([z.string(), z.number(), z.boolean()], WITH_VALUE_PROBLEM)
  .transform(String);

const withSchema = z
  .union(
    [z.array(z.unknown()), z.record(z.string(), z.unknown())],
    WITH_PROBLEM,
  )
  .transform((written, context): GivenValues => {
    if (Array.isArray(written)) {
      const values = z.array(valueSchema).safeParse(written);
      if (values.success) {
        return { kind: "arguments", values: values.data };
      }
      context.addIssue({
        code: "custom",
        message: "each argument of with: is text, a number, true or false",
      });
      return z.NEVER;
    }
    const values = z
      .record(
        z.string(),
        z.union([valueSchema, z.array(valueSchema)], WITH_VALUE_PROBLEM),
      )
      .safeParse(written);
    if (values.success) {
      return { kind: "named", values: values.data };
    }
    context.addIssue({
      code: "custom",
      message: WITH_VALUE_PROBLEM,
      path: values.error.issues[0]?.path.slice(0, 1) ?? [],
    });
    return z.NEVER;
  })
  .default(NO_VALUES);

const toolStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  tool: z
    .string("a tool: step names a tool, as clients/find")
    .trim()
    .min(1, "a tool: step names a tool, as clients/find")
    .refine(
      (tool) => !tool.includes(REFERENCE_START),
      "a tool: line takes no ${{ }}: the launch says which tools will run",
    ),
  with: withSchema,
  confirm: z.boolean().default(false),
  ...notifySchema,
  foreach: foreachSchema.foreach,
  max_parallel: foreachSchema.max_parallel,
  next: routeSchema.next,
  max: routeSchema.max,
});

export const TOOL_STEP_KEYS: readonly string[] = toolStepSchema.keyof().options;

const TOOL_KEYS_PROBLEM =
  "a tool: step takes only id:, with:, confirm:, foreach:, max_parallel:, next:, max: and notify:";

function headerProblem(key: string): string {
  return `the header of a tool says its ${key}, so a tool: step takes no ${key}:`;
}

const TOOL_STEP_REFUSED_KEYS = [
  { key: "outputs", problem: headerProblem("outputs") },
  { key: SECRETS_KEY, problem: headerProblem("secrets") },
  { key: "timeout", problem: headerProblem("timeout") },
  { key: WORKSPACE_KEY, problem: noWorkspaceProblem("tool") },
] as const;

export const toolsSchema = z
  .array(
    z
      .string()
      .trim()
      .transform((name) => name.replace(FOLDER_END, ""))
      .pipe(
        z
          .string()
          .min(1, "a name of tools: is not empty")
          .refine(
            (name) => !name.includes(REFERENCE_START),
            "tools: takes no ${{ }}: it names tools or folders of tools",
          ),
      ),
    "tools: is a list of tools and folders of tools, as [stats, clients/find]",
  )
  .refine(
    (names) => new Set(names).size === names.length,
    "tools: names each tool once",
  )
  .default([]);

export function toolStepOf(
  raw: Record<string, unknown>,
  {
    context,
    stepKeys,
  }: { context: z.RefinementCtx; stepKeys: readonly string[] },
): Step {
  const other = Object.keys(raw).find(
    (key) => stepKeys.includes(key) && !TOOL_STEP_KEYS.includes(key),
  );
  const refused =
    TOOL_STEP_REFUSED_KEYS.find(({ key }) => key in raw) ??
    (other === undefined ? null : { key: other, problem: TOOL_KEYS_PROBLEM });
  if (refused !== null) {
    context.addIssue({
      code: "custom",
      message: refused.problem,
      path: [refused.key],
    });
    return z.NEVER;
  }
  const parsed = toolStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const {
    id,
    tool,
    with: given,
    confirm,
    notify,
    foreach,
    next,
    max,
  } = foreachPicked({ ...parsed.data, workspace: "shared" }, context);
  if (confirmProblem({ confirm, foreach }, context)) {
    return z.NEVER;
  }
  const route = routeOf({ answer: null, next, max, on_fail: null }, context);
  return {
    kind: "tool",
    id,
    tool,
    given,
    foreach,
    outputs: null,
    confirm,
    notify: notifyOf({ notify, asks: confirm }, context),
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}
