import {
  foreachPicked,
  foreachSchema,
  noWorkspaceProblem,
  WORKSPACE_KEY,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-foreach.schema";
import {
  routeOf,
  routeSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  addIssueOf,
  stepIdSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-step-parts.schema";
import {
  agentSchema,
  MCP_KEY,
  SECRETS_KEY,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { z } from "zod";

export const WORKFLOW_KEY = "workflow";

export const workflowStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  workflow: z
    .string()
    .trim()
    .min(1, "a workflow: step names a workflow of the flows folder"),
  args: z.string().trim().min(1).nullable().default(null),
  agent: agentSchema,
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  foreach: foreachSchema.foreach,
  max_parallel: foreachSchema.max_parallel,
  ...routeSchema,
});

const WORKFLOW_STEP_REFUSED_KEYS = [
  { key: WORKSPACE_KEY, problem: noWorkspaceProblem("workflow") },
  {
    key: "session",
    problem: "a workflow: step starts a new conversation and takes no session:",
  },
  {
    key: MCP_KEY,
    problem:
      "a workflow: step gives its agents no MCP server and takes no mcp:",
  },
  {
    key: "outputs",
    problem:
      "a workflow: step returns its result as the output result and takes no outputs:",
  },
  {
    key: SECRETS_KEY,
    problem: "a workflow: step runs an agent and takes no secrets:",
  },
  {
    key: "then",
    problem: "a workflow: step goes on by itself and has no then:",
  },
] as const;

export function workflowStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  const refused = WORKFLOW_STEP_REFUSED_KEYS.find(({ key }) => key in raw);
  if (refused !== undefined) {
    context.addIssue({
      code: "custom",
      message: refused.problem,
      path: [refused.key],
    });
    return z.NEVER;
  }
  const parsed = workflowStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const { id, workflow, args, agent, model, effort, foreach, ...keys } =
    foreachPicked({ ...parsed.data, workspace: "shared" }, context);
  const route = routeOf(keys, context);
  return {
    kind: "workflow",
    id,
    workflow,
    args,
    agent,
    model,
    effort,
    foreach,
    place: null,
    route: route === null ? null : { ...route, place: null },
  };
}
