import {
  END_TARGET,
  FAILED_ANSWER,
  type FlowDefinition,
  type FlowProblem,
  OK_ANSWER,
  type RouteTarget,
  type StepNext,
  type StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { z } from "zod";

const MAX_ROUNDS = 99;

const ROUTING_VERSION = 2;

const ANSWER_REFERENCE =
  /^\$\{\{\s*steps\.(?<step>[^.\s]+)\.outputs\.(?<key>[A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/u;

const targetSchema = z
  .string()
  .trim()
  .min(1, "a next: target is not empty")
  .regex(/^\S+$/u, "a next: target has no space")
  .transform((to): RouteTarget =>
    to === END_TARGET ? { kind: "end" } : { kind: "step", id: to },
  );

const maxSchema = z
  .number()
  .int("max: is a whole number")
  .min(1, "max: is at least 1")
  .max(MAX_ROUNDS, `max: is at most ${String(MAX_ROUNDS)}`)
  .nullable()
  .default(null);

export const routeSchema = {
  answer: z
    .string()
    .trim()
    .transform((text, context) => {
      const groups = ANSWER_REFERENCE.exec(text)?.groups;
      if (groups?.step === undefined || groups.key === undefined) {
        context.addIssue({
          code: "custom",
          message: "answer: is one ${{ steps.<id>.outputs.<key> }}",
        });
        return z.NEVER;
      }
      return { step: groups.step, key: groups.key };
    })
    .nullable()
    .default(null),
  next: z
    .union(
      [
        targetSchema.transform((to): StepNext => ({ kind: "jump", to })),
        z.record(z.string(), targetSchema).transform((table): StepNext => ({
          kind: "table",
          edges: Object.entries(table).map(([answer, to]) => ({
            answer,
            to,
          })),
        })),
      ],
      "next: is a step id, end, or a table of answers to step ids",
    )
    .refine(
      (next) => next.kind === "jump" || next.edges.length > 0,
      "a next: table lists at least one answer",
    )
    .nullable()
    .default(null),
  max: maxSchema,
  on_fail: z
    .strictObject({
      goto: targetSchema,
      max: maxSchema,
    })
    .nullable()
    .default(null),
};

type RouteKeys = z.infer<z.ZodObject<typeof routeSchema>>;

export function routeOf(
  { answer, next, max, on_fail: onFail }: RouteKeys,
  context: z.RefinementCtx,
): StepRoute | null {
  if (next !== null && onFail !== null) {
    context.addIssue({
      code: "custom",
      message: "a step has next: or on_fail:, not both",
      path: ["on_fail"],
    });
    return z.NEVER;
  }
  if (onFail !== null) {
    if (max !== null) {
      context.addIssue({
        code: "custom",
        message: "the max: of on_fail: goes inside it",
        path: ["max"],
      });
      return z.NEVER;
    }
    return {
      answer,
      next: {
        kind: "table",
        edges: [
          { answer: OK_ANSWER, to: { kind: "below" } },
          { answer: FAILED_ANSWER, to: onFail.goto },
        ],
      },
      max: onFail.max,
    };
  }
  if (next === null) {
    const alone = answer === null ? (max === null ? null : "max") : "answer";
    if (alone !== null) {
      context.addIssue({
        code: "custom",
        message: `${alone}: goes with next:`,
        path: [alone],
      });
      return z.NEVER;
    }
    return null;
  }
  return { answer, next, max };
}

export function versionProblem(
  definition: FlowDefinition,
  placeOf: (index: number) => ProblemPlace | null,
): FlowProblem | null {
  if (definition.version >= ROUTING_VERSION) {
    return null;
  }
  const index = definition.steps.findIndex(
    (step) => step.kind !== "unknown" && step.route !== null,
  );
  if (index === -1) {
    return null;
  }
  return {
    reason: `Step ${String(index + 1)} has next:, which needs version: ${String(ROUTING_VERSION)} at the top of the flow.`,
    cause: null,
    place: placeOf(index),
    step: null,
    files: null,
  };
}
