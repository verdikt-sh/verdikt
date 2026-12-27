import { DURATION_WORDS } from "@repo/core/libs/text/written-duration";
import {
  foreachPicked,
  foreachSchema,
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
import {
  TOOLS_KEY,
  WITH_KEY,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-tool-step.schema";
import {
  MCP_KEY,
  outputsSchema,
  secretsSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  DEFAULT_SCRIPT_TIMEOUT_MS,
  ScriptPathDomainService,
} from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import { z } from "zod";

export const RUN_KEY = "run";
const TIMEOUT_PROBLEM = `a timeout is ${DURATION_WORDS}`;
const runStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  run: z
    .string()
    .trim()
    .min(1, "a run: path is not empty")
    .refine(
      (run) => !run.includes("${{"),
      "a run: line takes no ${{ }}: a script reads its inputs on stdin",
    ),
  timeout: z
    .union([z.string(), z.number()])
    .transform(String)
    .nullable()
    .default(null),
  outputs: outputsSchema,
  secrets: secretsSchema,
  confirm: z.boolean().default(false),
  ...notifySchema,
  ...foreachSchema,
  ...routeSchema,
});

export const RUN_STEP_KEYS: readonly string[] = runStepSchema.keyof().options;

const SCRIPT_STEP_REFUSED_KEYS = [
  { key: "then", problem: "a run: step goes on by itself and has no then:" },
  {
    key: "session",
    problem: "a run: step has no conversation and takes no session:",
  },
  { key: MCP_KEY, problem: "a run: step has no agent and takes no mcp:" },
  { key: "agent", problem: "a run: step has no agent and takes no agent:" },
  { key: TOOLS_KEY, problem: "a run: step has no agent and takes no tools:" },
  {
    key: WITH_KEY,
    problem: "a run: script reads its inputs on stdin and takes no with:",
  },
] as const;

const scriptPaths = new ScriptPathDomainService();
export function scriptStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  const refusedKey = SCRIPT_STEP_REFUSED_KEYS.find(({ key }) => key in raw);
  if (refusedKey !== undefined) {
    context.addIssue({
      code: "custom",
      message: refusedKey.problem,
      path: [RUN_KEY],
    });
    return z.NEVER;
  }
  const parsed = runStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const {
    id,
    run,
    timeout,
    outputs,
    secrets,
    confirm,
    notify,
    foreach,
    keep,
    state,
    budget,
    workspace,
    ...keys
  } = foreachPicked(parsed.data, context);
  if (confirmProblem({ confirm, foreach }, context)) {
    return z.NEVER;
  }
  const { path, problem } = scriptPaths.normalised(run);
  const timeoutMs =
    timeout === null
      ? DEFAULT_SCRIPT_TIMEOUT_MS
      : scriptPaths.timeoutMs(timeout.trim());
  const refused = problem ?? (timeoutMs === null ? TIMEOUT_PROBLEM : null);
  if (refused !== null || timeoutMs === null) {
    context.addIssue({
      code: "custom",
      message: refused ?? TIMEOUT_PROBLEM,
      path: [RUN_KEY],
    });
    return z.NEVER;
  }
  const route = routeOf(keys, context);
  return {
    kind: "script",
    id,
    path,
    timeoutMs,
    place: null,
    outputs,
    route: route === null ? null : { ...route, place: null },
    secrets,
    confirm,
    notify: notifyOf({ notify, asks: confirm }, context),
    foreach,
    keep,
    state,
    budget,
    workspace,
  };
}
