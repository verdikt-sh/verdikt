import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

export const claudeAccountNameSchema = z.string().trim().min(1).max(100);

export const claudeAccountSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(["default", "added"]),
  name: z.string().nullable(),
  state: z.enum([
    "signed-in",
    "signed-out",
    "signing-in",
    "unknown",
    "not-read",
  ]),
  email: z.string().nullable(),
  plan: z.string().nullable(),
});

export const claudeAccountListSchema = z.strictObject({
  accounts: z.array(claudeAccountSchema),
});

export const addClaudeAccountInputSchema = z.strictObject({
  name: claudeAccountNameSchema,
});

export const renameClaudeAccountInputSchema = z.strictObject({
  accountId: z.string().min(1),
  name: claudeAccountNameSchema,
});

export const claudeAccountInputSchema = z.strictObject({
  accountId: z.string().min(1),
});

export const enterSignInCodeInputSchema = z.strictObject({
  accountId: z.string().min(1),
  code: z.string().trim().min(1).max(4096),
});

export const signInChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("started") }),
  z.strictObject({
    kind: z.literal("link"),
    url: z.string(),
    manualUrl: z.string().nullable(),
  }),
  z.strictObject({
    kind: z.literal("signed-in"),
    email: z.string().nullable(),
    plan: z.string().nullable(),
  }),
  z.strictObject({
    kind: z.literal("failed"),
    reason: z.enum(["exited", "timed-out", "not-signed-in"]),
  }),
  z.strictObject({ kind: z.literal("cancelled") }),
]);

export const claudeAccountDoneSchema = z.null();

export const claudeAccountContract = {
  list: oc.output(claudeAccountListSchema),
  add: oc.input(addClaudeAccountInputSchema).output(claudeAccountSchema),
  rename: oc.input(renameClaudeAccountInputSchema).output(claudeAccountSchema),
  signInAgain: oc
    .input(claudeAccountInputSchema)
    .output(claudeAccountDoneSchema),
  watchSignIn: oc
    .input(claudeAccountInputSchema)
    .output(eventIterator(signInChangeSchema)),
  enterSignInCode: oc
    .input(enterSignInCodeInputSchema)
    .output(claudeAccountDoneSchema),
  cancelSignIn: oc
    .input(claudeAccountInputSchema)
    .output(claudeAccountDoneSchema),
  remove: oc.input(claudeAccountInputSchema).output(claudeAccountDoneSchema),
};

export type ClaudeAccount = z.infer<typeof claudeAccountSchema>;

export type ClaudeAccountList = z.infer<typeof claudeAccountListSchema>;

export type AddClaudeAccountInput = z.infer<typeof addClaudeAccountInputSchema>;

export type RenameClaudeAccountInput = z.infer<
  typeof renameClaudeAccountInputSchema
>;

export type ClaudeAccountInput = z.infer<typeof claudeAccountInputSchema>;

export type EnterSignInCodeInput = z.infer<typeof enterSignInCodeInputSchema>;

export type SignInChange = z.infer<typeof signInChangeSchema>;

export type ClaudeAccountDone = z.infer<typeof claudeAccountDoneSchema>;
