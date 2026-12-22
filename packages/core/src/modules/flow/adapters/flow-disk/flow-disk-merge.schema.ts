import { routeSchema } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  MERGE_ALL,
  RESOLVE_EFFORT,
  RESOLVE_MODEL,
  type ResolvePolicy,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { z } from "zod";

export const MERGE_KEY = "merge";

export const MERGE_VALUE_PROBLEM =
  "merge: is all on a merge step, which keeps every lane, or winner on a choose: step";

export const MERGE_KEYS_PROBLEM =
  "a merge: step takes only id:, merge:, resolve:, next: and max:";

const DEFAULT_RESOLVE: ResolvePolicy = {
  model: RESOLVE_MODEL,
  effort: RESOLVE_EFFORT,
  always: false,
};

const RESOLVE_PROBLEM =
  "resolve: is always, or holds model:, effort: and always:";

const resolveSchema = z
  .preprocess(
    (raw) => (raw === "always" ? { always: true } : raw),
    z.strictObject(
      {
        model: z.string().trim().min(1).default(RESOLVE_MODEL),
        effort: z.enum(SESSION_EFFORTS).default(RESOLVE_EFFORT),
        always: z.boolean().default(false),
      },
      RESOLVE_PROBLEM,
    ),
  )
  .default(DEFAULT_RESOLVE);

export const mergeKeys = {
  merge: z.literal(MERGE_ALL, MERGE_VALUE_PROBLEM),
  resolve: resolveSchema,
  next: routeSchema.next,
  max: routeSchema.max,
};
