import { z } from "zod";

const RESERVED_ID_PREFIX = "__";

export const stepIdSchema = z
  .string()
  .trim()
  .min(1, "a step id is not empty")
  .regex(/^\S+$/u, "a step id has no space")
  .refine(
    (id) => !id.startsWith(RESERVED_ID_PREFIX),
    `a step id does not start with ${RESERVED_ID_PREFIX}`,
  );

const CONFIRM_FOREACH_PROBLEM =
  "confirm: asks once before the step runs, so the step has no foreach:";

export function confirmProblem(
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

export function addIssueOf(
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
