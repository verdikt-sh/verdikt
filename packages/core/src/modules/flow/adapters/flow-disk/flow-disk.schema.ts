import type {
  FlowDefinition,
  FlowFile,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FLOW_PERMISSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { parseDocument } from "yaml";
import { z } from "zod";

const skillStepSchema = z.object({
  skill: z.string().trim().min(1),
  transition: z.enum(TRANSITIONS).default("waits"),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
});

const stepSchema = z
  .record(z.string(), z.unknown())
  .transform((raw, context): Step => {
    if (!("skill" in raw)) {
      return { kind: "unknown", type: Object.keys(raw)[0] ?? "empty" };
    }
    const { then: transition, ...rest } = raw;
    const parsed = skillStepSchema.safeParse({ ...rest, transition });
    if (!parsed.success) {
      context.addIssue({
        code: "custom",
        message: parsed.error.issues[0]?.message ?? "invalid step",
        path: (parsed.error.issues[0]?.path ?? []).map((key) =>
          key === "transition" ? "then" : key,
        ),
      });
      return z.NEVER;
    }
    return { kind: "skill", ...parsed.data };
  });

const flowSchema = z.object({
  description: z.string().nullable().default(null),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  permissions: z.enum(FLOW_PERMISSIONS).nullable().default(null),
  steps: z.array(stepSchema).nullable().default(null),
});

function definitionOf(parsed: z.infer<typeof flowSchema>): FlowDefinition {
  return { ...parsed, steps: parsed.steps ?? [] };
}

function problemOf(error: z.ZodError): string {
  const [issue] = error.issues;
  const where = issue?.path.join(".") ?? "";
  return where === ""
    ? `The flow is not valid: ${issue?.message ?? "unknown error"}.`
    : `The flow is not valid at ${where}: ${issue?.message ?? "unknown error"}.`;
}

export function flowFileOf(name: string, text: string): FlowFile {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    return { name, definition: null, problem: "The YAML is not valid." };
  }
  const parsed = flowSchema.safeParse(document.toJS() ?? {});
  return parsed.success
    ? { name, definition: definitionOf(parsed.data), problem: null }
    : { name, definition: null, problem: problemOf(parsed.error) };
}
