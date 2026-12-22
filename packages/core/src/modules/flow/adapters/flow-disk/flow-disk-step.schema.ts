import {
  CHOOSE_KEY,
  chooseKeys,
  chooseProblem,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-choose.schema";
import {
  foreachPicked,
  foreachSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-foreach.schema";
import {
  MERGE_KEY,
  MERGE_KEYS_PROBLEM,
  mergeKeys,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-merge.schema";
import {
  notifyOf,
  notifySchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-notify.schema";
import {
  routeOf,
  routeSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  AGENT_SECRETS_PROBLEM,
  agentSchema,
  askFieldsSchema,
  MCP_KEY,
  mcpSchema,
  outputsSchema,
  SECRETS_KEY,
  secretsSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  STEP_SESSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  DEFAULT_SCRIPT_TIMEOUT_MS,
  ScriptPathDomainService,
} from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { z } from "zod";

const RESERVED_ID_PREFIX = "__";

const stepIdSchema = z
  .string()
  .trim()
  .min(1, "a step id is not empty")
  .regex(/^\S+$/u, "a step id has no space")
  .refine(
    (id) => !id.startsWith(RESERVED_ID_PREFIX),
    `a step id does not start with ${RESERVED_ID_PREFIX}`,
  );

const skillStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  skill: z.string().trim().min(1),
  args: z.string().trim().min(1).nullable().default(null),
  transition: z.enum(TRANSITIONS).default("waits"),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  session: z.enum(STEP_SESSIONS).default("new"),
  outputs: outputsSchema,
  confirm: z.boolean().default(false),
  mcp: mcpSchema,
  agent: agentSchema,
  ...notifySchema,
  ...foreachSchema,
  ...routeSchema,
});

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

const askStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  ask: z.string().trim().min(1, "an ask: question is not empty"),
  fields: askFieldsSchema,
  ...notifySchema,
  next: routeSchema.next,
  max: routeSchema.max,
});

const chooseStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  ...chooseKeys,
});

const mergeStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  ...mergeKeys,
});

export const STEP_KEYS: readonly string[] = [
  ...new Set([
    ...skillStepSchema
      .keyof()
      .options.map((key) => (key === "transition" ? "then" : key)),
    ...runStepSchema.keyof().options,
    ...askStepSchema.keyof().options,
    ...chooseStepSchema.keyof().options,
    ...mergeStepSchema.keyof().options,
  ]),
];

export const NO_SKILL_PROBLEM = "no-skill";

const TIMEOUT_PROBLEM = "a timeout is 90s, 10m or 2h, from 1s to 24h";

export const RUN_KEY = "run";

export const ASK_KEY = "ask";

export const STEP_KIND_KEYS: Readonly<
  Record<Exclude<Step["kind"], "unknown">, string>
> = {
  skill: "skill",
  script: RUN_KEY,
  ask: ASK_KEY,
  choose: CHOOSE_KEY,
  merge: MERGE_KEY,
};

const ASK_STEP_KEYS: readonly string[] = askStepSchema.keyof().options;

const ASK_KEYS_PROBLEM =
  "an ask: step takes only id:, fields:, notify:, next: and max:";

const CHOOSE_STEP_KEYS: readonly string[] = chooseStepSchema.keyof().options;

const CHOOSE_KEYS_PROBLEM =
  "a choose: step takes only id:, ask:, suggest:, answer:, notify:, merge:, next: and max:";

const MERGE_STEP_KEYS: readonly string[] = mergeStepSchema.keyof().options;

const ONE_KIND_PROBLEM =
  "a step is one of skill:, run:, ask:, choose: or merge:";

const CONFIRM_FOREACH_PROBLEM =
  "confirm: asks once before the step runs, so the step has no foreach:";

function confirmProblem(
  step: { confirm: boolean; foreach: string | null },
  context: z.RefinementCtx,
): boolean {
  if (step.confirm && step.foreach !== null) {
    context.addIssue({
      code: "custom",
      message: CONFIRM_FOREACH_PROBLEM,
      path: ["confirm"],
    });
    return true;
  }
  return false;
}

function askStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  if ("skill" in raw || RUN_KEY in raw) {
    context.addIssue({
      code: "custom",
      message: ONE_KIND_PROBLEM,
      path: [ASK_KEY],
    });
    return z.NEVER;
  }
  const otherKey = Object.keys(raw).find(
    (key) => STEP_KEYS.includes(key) && !ASK_STEP_KEYS.includes(key),
  );
  if (otherKey !== undefined) {
    context.addIssue({
      code: "custom",
      message: ASK_KEYS_PROBLEM,
      path: [otherKey],
    });
    return z.NEVER;
  }
  const parsed = askStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const { id, ask, fields, next, max } = parsed.data;
  const route = routeOf({ answer: null, next, max, on_fail: null }, context);
  return {
    kind: "ask",
    id,
    question: ask,
    fields,
    notify: notifyOf(
      { ...parsed.data, fills: fields.some(({ required }) => required) },
      context,
    ),
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}

function chooseStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  if ("skill" in raw || RUN_KEY in raw) {
    context.addIssue({
      code: "custom",
      message: ONE_KIND_PROBLEM,
      path: [CHOOSE_KEY],
    });
    return z.NEVER;
  }
  const otherKey = Object.keys(raw).find(
    (key) => STEP_KEYS.includes(key) && !CHOOSE_STEP_KEYS.includes(key),
  );
  if (otherKey !== undefined) {
    context.addIssue({
      code: "custom",
      message: CHOOSE_KEYS_PROBLEM,
      path: [otherKey],
    });
    return z.NEVER;
  }
  const parsed = chooseStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const problem = chooseProblem(parsed.data);
  if (problem !== null) {
    context.addIssue({
      code: "custom",
      message: problem.message,
      path: [problem.key],
    });
    return z.NEVER;
  }
  const { id, choose, ask, suggest, answer, next, max } = parsed.data;
  const route = routeOf({ answer: null, next, max, on_fail: null }, context);
  return {
    kind: "choose",
    id,
    variants: choose,
    question: ask,
    judge: answer ?? suggest,
    decides: answer !== null,
    notify: notifyOf(parsed.data, context),
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}

function mergeStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  if ("skill" in raw || RUN_KEY in raw) {
    context.addIssue({
      code: "custom",
      message: ONE_KIND_PROBLEM,
      path: [MERGE_KEY],
    });
    return z.NEVER;
  }
  const otherKey =
    Object.keys(raw).find(
      (key) => STEP_KEYS.includes(key) && !MERGE_STEP_KEYS.includes(key),
    ) ?? null;
  if (otherKey !== null) {
    context.addIssue({
      code: "custom",
      message: MERGE_KEYS_PROBLEM,
      path: [otherKey],
    });
    return z.NEVER;
  }
  const parsed = mergeStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const { id, resolve, next, max } = parsed.data;
  const route = routeOf({ answer: null, next, max, on_fail: null }, context);
  return {
    kind: "merge",
    id,
    resolve,
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}

const SCRIPT_STEP_REFUSED_KEYS = [
  { key: "then", problem: "a run: step goes on by itself and has no then:" },
  {
    key: "session",
    problem: "a run: step has no conversation and takes no session:",
  },
  { key: MCP_KEY, problem: "a run: step has no agent and takes no mcp:" },
  { key: "agent", problem: "a run: step has no agent and takes no agent:" },
] as const;

const scriptPaths = new ScriptPathDomainService();

function addIssueOf(
  context: z.RefinementCtx,
  issue: z.core.$ZodIssue | undefined,
): void {
  const path = (issue?.path ?? []).map((key) =>
    key === "transition" ? "then" : key,
  );
  if (issue?.code === "unrecognized_keys") {
    context.addIssue({ code: "unrecognized_keys", keys: issue.keys, path });
    return;
  }
  context.addIssue({
    code: "custom",
    message: issue?.message ?? "invalid step",
    path,
    params: issue?.code === "custom" ? issue.params : undefined,
  });
}

function scriptStepOf(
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

export const stepSchema = z
  .record(z.string(), z.unknown())
  .transform((raw, context): Step => {
    if (CHOOSE_KEY in raw) {
      return chooseStepOf(raw, context);
    }
    if (ASK_KEY in raw) {
      return askStepOf(raw, context);
    }
    if (MERGE_KEY in raw) {
      return mergeStepOf(raw, context);
    }
    if ("run" in raw && !("skill" in raw)) {
      return scriptStepOf(raw, context);
    }
    if (!("skill" in raw)) {
      const type = Object.keys(raw).find((key) => !STEP_KEYS.includes(key));
      if (type !== undefined) {
        return { kind: "unknown", type };
      }
      context.addIssue({
        code: "custom",
        params: { problem: NO_SKILL_PROBLEM },
      });
      return z.NEVER;
    }
    if (SECRETS_KEY in raw) {
      context.addIssue({
        code: "custom",
        message: AGENT_SECRETS_PROBLEM,
        path: [SECRETS_KEY],
      });
      return z.NEVER;
    }
    const { then: transition, ...rest } = raw;
    const parsed = skillStepSchema.safeParse({ ...rest, transition });
    if (!parsed.success) {
      addIssueOf(context, parsed.error.issues[0]);
      return z.NEVER;
    }
    const {
      answer,
      next,
      max,
      on_fail: onFail,
      notify,
      ...step
    } = foreachPicked(parsed.data, context);
    if (confirmProblem(step, context)) {
      return z.NEVER;
    }
    const route = routeOf({ answer, next, max, on_fail: onFail }, context);
    return {
      kind: "skill",
      ...step,
      notify: notifyOf({ notify, asks: step.confirm }, context),
      place: null,
      route: route === null ? null : { ...route, place: null },
    };
  });
