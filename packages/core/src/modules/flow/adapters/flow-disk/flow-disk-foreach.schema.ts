import { z } from "zod";

export const foreachSchema = {
  foreach: z
    .string()
    .trim()
    .min(1, "a foreach: list is not empty")
    .nullable()
    .default(null),
  max_parallel: z.number("max_parallel: is a number").nullable().default(null),
};

const MAX_PARALLEL_KEY = "max_parallel";

const MAX_PARALLEL_PROBLEM =
  "max_parallel: is 1: the items of a foreach: step run one after the other";

const MAX_PARALLEL_ALONE_PROBLEM = "max_parallel: goes with a foreach: list";

export interface ForeachKeys {
  foreach: string | null;
  max_parallel: number | null;
}

export function foreachPicked<T extends ForeachKeys>(
  data: T,
  context: z.RefinementCtx,
): Omit<T, "max_parallel"> {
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
