import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { agentIdSchema } from "./preference.contract.js";

export const personalSpaceIdSchema = z.literal("personal");

export const accountSpaceIdSchema = z.union([personalSpaceIdSchema, z.uuid()]);

export const agentAccountIdSchema = z.string().min(1);

export const agentAccountSchema = z.strictObject({
  id: agentAccountIdSchema,
  provider: agentIdSchema,
  own: z.boolean(),
  email: z.string().nullable(),
  plan: z.string().nullable(),
  state: z.enum(["signed-in", "signed-out", "unknown"]),
  signingIn: z.boolean(),
});

export const spaceAccountSchema = z.strictObject({
  spaceId: accountSpaceIdSchema,
  provider: agentIdSchema,
  accountId: agentAccountIdSchema.nullable(),
});

export const sessionAccountSchema = z.strictObject({
  sessionId: z.string(),
  accountId: agentAccountIdSchema.nullable(),
  nextAccountId: agentAccountIdSchema.nullable(),
  waiting: z.enum(["signed-out", "not-chosen"]).nullable(),
  choice: z
    .strictObject({
      fromAccountId: agentAccountIdSchema,
      toAccountId: agentAccountIdSchema,
    })
    .nullable(),
});

export const addingAccountSchema = z.strictObject({
  accountId: agentAccountIdSchema,
  provider: agentIdSchema,
});

export const agentAccountOverviewSchema = z.strictObject({
  accounts: z.array(agentAccountSchema),
  adding: z.array(addingAccountSchema),
  spaces: z.array(spaceAccountSchema),
  sessions: z.array(sessionAccountSchema),
});

export const agentAccountOverviewSnapshotSchema = z.strictObject({
  overview: agentAccountOverviewSchema,
  next: z.number().int().nonnegative(),
});

export const watchAgentAccountsInputSchema = z.strictObject({
  after: z.number().int().nonnegative(),
});

export const addAgentAccountInputSchema = z.strictObject({
  provider: agentIdSchema,
});

export const addedAgentAccountSchema = z.strictObject({
  accountId: agentAccountIdSchema,
});

export const agentAccountInputSchema = z.strictObject({
  accountId: agentAccountIdSchema,
});

export const enterAccountCodeInputSchema = z.strictObject({
  accountId: agentAccountIdSchema,
  code: z.string().trim().min(1).max(4096),
});

export const accountSignInChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("started") }),
  z.strictObject({
    kind: z.literal("link"),
    url: z.string(),
    manualUrl: z.string().nullable(),
    opened: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("signed-in"),
    accountId: agentAccountIdSchema,
    email: z.string().nullable(),
  }),
  z.strictObject({
    kind: z.literal("failed"),
    reason: z.enum([
      "exited",
      "timed-out",
      "not-signed-in",
      "already-listed",
      "other-account",
    ]),
    email: z.string().nullable(),
  }),
  z.strictObject({ kind: z.literal("cancelled") }),
]);

export const spaceChangeInputSchema = z.strictObject({
  spaceId: accountSpaceIdSchema,
  accountId: agentAccountIdSchema,
});

export const spaceChangeFactsSchema = z.strictObject({
  running: z.number().int().nonnegative(),
  interrupted: z.number().int().nonnegative(),
  inFlowRuns: z.number().int().nonnegative(),
});

export const changeSpaceAccountInputSchema = z.strictObject({
  spaceId: accountSpaceIdSchema,
  accountId: agentAccountIdSchema,
  running: z.enum(["keep", "restart", "each"]),
});

export const agentAccountOverviewInputSchema = z
  .strictObject({ readsSignIns: z.boolean() })
  .default({ readsSignIns: false });

export const chooseSessionAccountInputSchema = z.strictObject({
  sessionId: z.string().min(1),
  accountId: agentAccountIdSchema,
});

export const agentAccountDoneSchema = z.null();

export const agentAccountContract = {
  overview: oc
    .input(agentAccountOverviewInputSchema)
    .output(agentAccountOverviewSnapshotSchema),
  watchOverview: oc
    .input(watchAgentAccountsInputSchema)
    .output(eventIterator(agentAccountOverviewSnapshotSchema)),
  add: oc.input(addAgentAccountInputSchema).output(addedAgentAccountSchema),
  signIn: oc.input(agentAccountInputSchema).output(agentAccountDoneSchema),
  watchSignIn: oc
    .input(agentAccountInputSchema)
    .output(eventIterator(accountSignInChangeSchema)),
  enterCode: oc
    .input(enterAccountCodeInputSchema)
    .output(agentAccountDoneSchema),
  cancelSignIn: oc
    .input(agentAccountInputSchema)
    .output(agentAccountDoneSchema),
  remove: oc.input(agentAccountInputSchema).output(agentAccountDoneSchema),
  changeFacts: oc.input(spaceChangeInputSchema).output(spaceChangeFactsSchema),
  changeSpaceAccount: oc
    .input(changeSpaceAccountInputSchema)
    .output(agentAccountDoneSchema),
  chooseForSession: oc
    .input(chooseSessionAccountInputSchema)
    .output(agentAccountDoneSchema),
};

export type AgentAccount = z.infer<typeof agentAccountSchema>;
export type AddingAccount = z.infer<typeof addingAccountSchema>;
export type SpaceAccount = z.infer<typeof spaceAccountSchema>;
export type SessionAccount = z.infer<typeof sessionAccountSchema>;
export type AgentAccountOverview = z.infer<typeof agentAccountOverviewSchema>;
export type AgentAccountOverviewInput = z.infer<
  typeof agentAccountOverviewInputSchema
>;
export type AgentAccountOverviewSnapshot = z.infer<
  typeof agentAccountOverviewSnapshotSchema
>;
export type WatchAgentAccountsInput = z.infer<
  typeof watchAgentAccountsInputSchema
>;
export type AddAgentAccountInput = z.infer<typeof addAgentAccountInputSchema>;
export type AddedAgentAccount = z.infer<typeof addedAgentAccountSchema>;
export type AgentAccountInput = z.infer<typeof agentAccountInputSchema>;
export type EnterAccountCodeInput = z.infer<typeof enterAccountCodeInputSchema>;
export type AccountSignInChange = z.infer<typeof accountSignInChangeSchema>;
export type SpaceChangeInput = z.infer<typeof spaceChangeInputSchema>;
export type SpaceChangeFacts = z.infer<typeof spaceChangeFactsSchema>;
export type ChangeSpaceAccountInput = z.infer<
  typeof changeSpaceAccountInputSchema
>;
export type ChooseSessionAccountInput = z.infer<
  typeof chooseSessionAccountInputSchema
>;
export type AgentAccountDone = z.infer<typeof agentAccountDoneSchema>;
