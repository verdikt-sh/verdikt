import {
  CHOOSE_KEY,
  chooseKeys,
  chooseProblem,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-choose.schema";
import {
  foreachPicked,
  foreachSchema,
  noWorkspaceProblem,
  WORKSPACE_KEY,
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
  RUN_KEY,
  RUN_STEP_KEYS,
  scriptStepOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-run-step.schema";
import {
  addIssueOf,
  confirmProblem,
  stepIdSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-step-parts.schema";
import {
  TOOL_KEY,
  TOOL_STEP_KEYS,
  toolsSchema,
  toolStepOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-tool-step.schema";
import {
  AGENT_SECRETS_PROBLEM,
  agentSchema,
  askFieldsSchema,
  mcpSchema,
  outputsSchema,
  SECRETS_KEY,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import {
  WORKFLOW_KEY,
  workflowStepOf,
  workflowStepSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-workflow.schema";
import { FLOW_TOKEN } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  STEP_SESSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { z } from "zod";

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
  tools: toolsSchema,
  agent: agentSchema,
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

const flowStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  flow: z.string().trim(),
  foreach: foreachSchema.foreach,
  max_parallel: foreachSchema.max_parallel,
  ...routeSchema,
});

export const STEP_KEYS: readonly string[] = [
  ...new Set([
    ...skillStepSchema
      .keyof()
      .options.map((key) => (key === "transition" ? "then" : key)),
    ...RUN_STEP_KEYS,
    ...TOOL_STEP_KEYS,
    ...askStepSchema.keyof().options,
    ...chooseStepSchema.keyof().options,
    ...mergeStepSchema.keyof().options,
    ...flowStepSchema.keyof().options,
    ...workflowStepSchema.keyof().options,
  ]),
];

export const NO_SKILL_PROBLEM = "no-skill";

export const ASK_KEY = "ask";

export const FLOW_KEY = "flow";

export const STEP_KIND_KEYS: Readonly<
  Record<Exclude<Step["kind"], "unknown">, string>
> = {
  skill: "skill",
  script: RUN_KEY,
  tool: TOOL_KEY,
  ask: ASK_KEY,
  choose: CHOOSE_KEY,
  merge: MERGE_KEY,
  flow: FLOW_KEY,
  workflow: WORKFLOW_KEY,
};

const ASK_STEP_KEYS: readonly string[] = askStepSchema.keyof().options;

const ASK_KEYS_PROBLEM =
  "an ask: step takes only id:, fields:, notify:, next: and max:";

const CHOOSE_STEP_KEYS: readonly string[] = chooseStepSchema.keyof().options;

const CHOOSE_KEYS_PROBLEM =
  "a choose: step takes only id:, ask:, suggest:, answer:, notify:, merge:, next: and max:";

const MERGE_STEP_KEYS: readonly string[] = mergeStepSchema.keyof().options;

const ONE_KIND_PROBLEM =
  "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:";

const FLOW_STEP_KEYS: readonly string[] = flowStepSchema.keyof().options;

const FLOW_KEYS_PROBLEM =
  "a flow: step takes only id:, foreach:, max_parallel:, next:, max:, on_fail: and answer:";

const FLOW_NAME_PROBLEM = "a flow: step names a flow, as /<name>";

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

function oneKindProblem(kind: string, context: z.RefinementCtx): Step {
  context.addIssue({
    code: "custom",
    message: ONE_KIND_PROBLEM,
    path: [kind],
  });
  return z.NEVER;
}

function namesOtherKind(raw: Record<string, unknown>, kind: string): boolean {
  return Object.values(STEP_KIND_KEYS).some(
    (key) => key !== kind && key in raw,
  );
}

function flowKeyProblem(raw: Record<string, unknown>): {
  key: string;
  problem: string;
} | null {
  if (namesOtherKind(raw, FLOW_KEY)) {
    return { key: FLOW_KEY, problem: ONE_KIND_PROBLEM };
  }
  if (WORKSPACE_KEY in raw) {
    return { key: WORKSPACE_KEY, problem: noWorkspaceProblem("flow") };
  }
  const other = Object.keys(raw).find(
    (key) => STEP_KEYS.includes(key) && !FLOW_STEP_KEYS.includes(key),
  );
  return other === undefined
    ? null
    : { key: other, problem: FLOW_KEYS_PROBLEM };
}

function flowStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  const refused = flowKeyProblem(raw);
  if (refused !== null) {
    context.addIssue({
      code: "custom",
      message: refused.problem,
      path: [refused.key],
    });
    return z.NEVER;
  }
  const parsed = flowStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const { id, flow, foreach, ...keys } = foreachPicked(
    { ...parsed.data, workspace: "shared" },
    context,
  );
  const groups = FLOW_TOKEN.exec(
    flow.startsWith("/") ? flow : `/${flow}`,
  )?.groups;
  if (groups?.name === undefined) {
    context.addIssue({
      code: "custom",
      message: FLOW_NAME_PROBLEM,
      path: [FLOW_KEY],
    });
    return z.NEVER;
  }
  const argument = groups.argument?.trim() ?? "";
  const route = routeOf(keys, context);
  return {
    kind: "flow",
    id,
    flow: groups.name,
    argument: argument === "" ? null : argument,
    foreach,
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}

export const stepSchema = z
  .record(z.string(), z.unknown())
  .transform((raw, context): Step => {
    if (FLOW_KEY in raw) {
      return flowStepOf(raw, context);
    }
    if (WORKFLOW_KEY in raw) {
      return namesOtherKind(raw, WORKFLOW_KEY)
        ? oneKindProblem(WORKFLOW_KEY, context)
        : workflowStepOf(raw, context);
    }
    if (TOOL_KEY in raw) {
      return namesOtherKind(raw, TOOL_KEY)
        ? oneKindProblem(TOOL_KEY, context)
        : toolStepOf(raw, { context, stepKeys: STEP_KEYS });
    }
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
        return { kind: "unknown", type, place: null };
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
