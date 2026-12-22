import { notifySchema } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-notify.schema";
import { routeSchema } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import type { JudgeSource } from "@repo/core/modules/flow/domain/flow/flow.types";
import { z } from "zod";

export const CHOOSE_KEY = "choose";

const VARIANTS_REFERENCE =
  /^\$\{\{\s*steps\.(?<step>[^.\s]+)\.outputs\s*\}\}$/u;

const JUDGE_REFERENCE =
  /^\$\{\{\s*steps\.(?<step>[^.\s]+)\.outputs(?:\.(?<key>[A-Za-z_][A-Za-z0-9_]*))?\s*\}\}$/u;

function judgeSchema(key: "answer" | "suggest") {
  return z
    .string()
    .trim()
    .transform((text, context): JudgeSource => {
      const groups = JUDGE_REFERENCE.exec(text)?.groups;
      if (groups?.step === undefined) {
        context.addIssue({
          code: "custom",
          message: `${key}: is one \${{ steps.<id>.outputs }} or \${{ steps.<id>.outputs.<key> }}`,
        });
        return z.NEVER;
      }
      return { step: groups.step, key: groups.key ?? null };
    })
    .nullable()
    .default(null);
}

export const chooseKeys = {
  choose: z
    .string()
    .trim()
    .transform((text, context) => {
      const step = VARIANTS_REFERENCE.exec(text)?.groups?.step;
      if (step === undefined) {
        context.addIssue({
          code: "custom",
          message:
            "choose: names the variants of a foreach: step, as ${{ steps.<id>.outputs }}",
        });
        return z.NEVER;
      }
      return step;
    }),
  ask: z
    .string()
    .trim()
    .min(1, "an ask: question is not empty")
    .nullable()
    .default(null),
  suggest: judgeSchema("suggest"),
  answer: judgeSchema("answer"),
  ...notifySchema,
  merge: z
    .literal(
      "winner",
      "a choose: step keeps one variant, so its merge: is winner",
    )
    .nullable()
    .default(null),
  next: routeSchema.next,
  max: routeSchema.max,
};

export type ChooseKeys = z.infer<z.ZodObject<typeof chooseKeys>>;

export function chooseProblem({
  ask,
  suggest,
  answer,
  notify,
}: ChooseKeys): { message: string; key: string } | null {
  if (answer !== null) {
    const other =
      ask !== null
        ? "ask"
        : suggest !== null
          ? "suggest"
          : notify !== null
            ? "notify"
            : null;
    return other === null
      ? null
      : {
          message: `answer: lets the judge choose alone, so a choose: step with it has no ${other}:`,
          key: other,
        };
  }
  if (ask === null) {
    return {
      message:
        "a choose: step asks a person with ask:, or lets a judge choose with answer:",
      key: CHOOSE_KEY,
    };
  }
  return null;
}
