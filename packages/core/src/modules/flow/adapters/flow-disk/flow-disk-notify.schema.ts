import { secretsSchema } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import type { NotifyScript } from "@repo/core/modules/flow/domain/flow/flow.types";
import { ScriptPathDomainService } from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import { z } from "zod";

export const NOTIFY_KEY = "notify";

const NOTIFY_CONFIRM_PROBLEM =
  "notify: relays a question: a skill:, run: or tool: step takes it with confirm: true";

const NOTIFY_FIELDS_PROBLEM =
  "notify: relays no fields, so an ask: with a required field takes no notify:";

const scriptPaths = new ScriptPathDomainService();

const pathSchema = z
  .string()
  .trim()
  .min(1, "a notify: path is not empty")
  .refine(
    (run) => !run.includes("${{"),
    "a notify: script takes no ${{ }}: it reads the question on stdin",
  );

const withSchema = z
  .record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean()]).transform(String),
    "with: is a map of names to values",
  )
  .default({});

export const notifySchema = {
  notify: z
    .union(
      [
        pathSchema.transform((run) => ({ run, with: {}, secrets: [] })),
        z.strictObject({
          run: pathSchema,
          with: withSchema,
          secrets: secretsSchema,
        }),
      ],
      "notify: is the path of a script, or { run:, with:, secrets: }",
    )
    .nullable()
    .default(null),
};

type NotifyKeys = z.infer<z.ZodObject<typeof notifySchema>>;

export function notifyOf(
  {
    notify,
    asks = true,
    fills = false,
  }: NotifyKeys & { asks?: boolean; fills?: boolean },
  context: z.RefinementCtx,
): NotifyScript | null {
  if (notify === null) {
    return null;
  }
  if (!asks || fills) {
    context.addIssue({
      code: "custom",
      message: asks ? NOTIFY_FIELDS_PROBLEM : NOTIFY_CONFIRM_PROBLEM,
      path: [NOTIFY_KEY],
    });
    return z.NEVER;
  }
  const { path, problem } = scriptPaths.normalised(notify.run, NOTIFY_KEY);
  if (problem !== null) {
    context.addIssue({
      code: "custom",
      message: problem,
      path: [NOTIFY_KEY],
    });
    return z.NEVER;
  }
  return { path, with: notify.with, secrets: notify.secrets };
}
