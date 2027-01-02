import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  askToolsOfSchema,
  filledInputsSchema,
  launchFromSchema,
  withoutToolsSchema,
} from "./flow-local.js";
import { stepTargetSchema } from "./flow-run-step.js";
import {
  agentIdSchema,
  effortSchema,
  modelSchema,
  permissionModeSchema,
} from "./preference.contract.js";
import { PROMPT_MAX_LENGTH } from "./task-title.js";

export const sessionStatusSchema = z.enum([
  "idle",
  "working",
  "unread",
  "needs-input",
  "failed",
]);

export const sessionStateSchema = z.enum(["on", "off"]);

export const sessionSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  status: sessionStatusSchema,
  markedUnread: z.boolean(),
  state: sessionStateSchema,
  lastActiveAt: z.iso.datetime(),
  conversationMissing: z.boolean(),
  agent: z.string(),
});

export const sessionPromptSchema = z
  .string()
  .trim()
  .min(1)
  .max(PROMPT_MAX_LENGTH);

export const sessionChoicesSchema = z.object({
  agent: agentIdSchema.optional(),
  model: modelSchema,
  effort: effortSchema,
  permissionMode: permissionModeSchema,
  fastMode: z.boolean(),
});

export const createSessionInputSchema = sessionChoicesSchema.extend({
  id: z.uuidv7(),
  taskId: z.uuid(),
  prompt: sessionPromptSchema,
  inputs: filledInputsSchema,
  from: launchFromSchema,
  withoutTools: withoutToolsSchema,
  askToolsOf: askToolsOfSchema,
  stepsAgent: agentIdSchema.nullish(),
});

export const sessionCreatedSchema = z.strictObject({
  session: sessionSchema.nullable(),
  flowStep: stepTargetSchema.nullable(),
});

export const turnSessionInputSchema = z.object({
  sessionId: z.uuid(),
  state: sessionStateSchema,
});

export const renameSessionInputSchema = z.object({
  sessionId: z.uuid(),
  title: z.string().trim().min(1),
});

export const viewSessionInputSchema = z.object({
  sessionId: z.uuid().nullable(),
  opened: z.boolean().default(false),
});

export const markSessionUnreadInputSchema = z.object({
  sessionId: z.uuid(),
});

export const markSessionReadInputSchema = z.object({
  sessionId: z.uuid(),
});

export const sendToSessionInputSchema = z.object({
  sessionId: z.uuid(),
  text: sessionPromptSchema,
});

export const interruptSessionInputSchema = z.object({
  sessionId: z.uuid(),
});

export const sessionKeySchema = z.enum([
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "Enter",
  "Escape",
  "Tab",
  "Shift+Tab",
  "Space",
  "Up",
  "Down",
  "Left",
  "Right",
]);

export const pressInSessionInputSchema = z.object({
  sessionId: z.uuid(),
  keys: z.array(sessionKeySchema).min(1).max(20),
});

export const startSessionInputSchema = z.object({
  sessionId: z.uuid(),
});

export const sessionStartOutcomeSchema = z
  .strictObject({
    kind: z.enum([
      "started",
      "played-by-flow",
      "off",
      "worktree-failed",
      "failed",
    ]),
    code: z.string().nullable(),
  })
  .nullable();

export const archiveSessionInputSchema = z.object({
  sessionId: z.uuid(),
});

export const restoreSessionInputSchema = z.object({
  taskId: z.uuid(),
  sessionId: z.uuid(),
});

export const sessionStatusChangeSchema = z.strictObject({
  sessionId: z.uuid(),
  status: sessionStatusSchema,
  markedUnread: z.boolean(),
  silent: z.boolean(),
});

export const sessionStatusChangesSchema = z.strictObject({
  changes: z.array(sessionStatusChangeSchema),
});

export const sessionTitleChangeSchema = z.strictObject({
  sessionId: z.uuid(),
  title: z.string(),
});

export const sessionDoneSchema = z.null();

export const agentInstructionSchema = z.strictObject({
  text: z.string(),
  lines: z.number().int().nonnegative(),
});

export const sessionAdditionKindSchema = z.enum([
  "flow-step",
  "flow-change",
  "flow-new",
  "tool-change",
  "tool-new",
]);

export const sessionAdditionPartSchema = z.strictObject({
  place: z.enum(["system-prompt", "first-message"]),
  text: z.string(),
});

export const sessionAdditionsSchema = z.strictObject({
  additions: z.array(
    z.strictObject({
      kind: sessionAdditionKindSchema,
      parts: z.array(sessionAdditionPartSchema),
    }),
  ),
});

export const sessionScreenInputSchema = z.object({
  sessionId: z.uuid(),
});

export const sessionScreenSchema = z
  .strictObject({ screen: z.string() })
  .nullable();

export const sessionScreenKeptSchema = z.strictObject({ kept: z.boolean() });

export const sessionContract = {
  create: oc.input(createSessionInputSchema).output(sessionCreatedSchema),
  turn: oc.input(turnSessionInputSchema).output(sessionDoneSchema),
  rename: oc.input(renameSessionInputSchema).output(sessionDoneSchema),
  view: oc.input(viewSessionInputSchema).output(sessionDoneSchema),
  markUnread: oc.input(markSessionUnreadInputSchema).output(sessionDoneSchema),
  markRead: oc.input(markSessionReadInputSchema).output(sessionDoneSchema),
  send: oc.input(sendToSessionInputSchema).output(sessionDoneSchema),
  interrupt: oc.input(interruptSessionInputSchema).output(sessionDoneSchema),
  press: oc.input(pressInSessionInputSchema).output(sessionDoneSchema),
  start: oc.input(startSessionInputSchema).output(sessionDoneSchema),
  startSettled: oc
    .input(startSessionInputSchema)
    .output(sessionStartOutcomeSchema),
  archive: oc.input(archiveSessionInputSchema).output(sessionDoneSchema),
  restore: oc.input(restoreSessionInputSchema).output(sessionSchema),
  watchStatuses: oc.output(eventIterator(sessionStatusChangesSchema)),
  watchTitles: oc.output(eventIterator(sessionTitleChangeSchema)),
  agentInstruction: oc.output(agentInstructionSchema),
  additions: oc.output(sessionAdditionsSchema),
  lastScreen: oc.input(sessionScreenInputSchema).output(sessionScreenSchema),
  keepScreen: oc
    .input(sessionScreenInputSchema)
    .output(sessionScreenKeptSchema),
};

export type SessionStatus = z.infer<typeof sessionStatusSchema>;
export type SessionState = z.infer<typeof sessionStateSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type SessionChoices = z.infer<typeof sessionChoicesSchema>;
export type CreateSessionInput = z.infer<typeof createSessionInputSchema>;
export type SessionCreated = z.infer<typeof sessionCreatedSchema>;
export type TurnSessionInput = z.infer<typeof turnSessionInputSchema>;
export type RenameSessionInput = z.infer<typeof renameSessionInputSchema>;
export type SessionDone = z.infer<typeof sessionDoneSchema>;
export type ViewSessionInput = z.infer<typeof viewSessionInputSchema>;
export type MarkSessionUnreadInput = z.infer<
  typeof markSessionUnreadInputSchema
>;
export type MarkSessionReadInput = z.infer<typeof markSessionReadInputSchema>;
export type SendToSessionInput = z.infer<typeof sendToSessionInputSchema>;
export type InterruptSessionInput = z.infer<typeof interruptSessionInputSchema>;
export type SessionKey = z.infer<typeof sessionKeySchema>;
export type PressInSessionInput = z.infer<typeof pressInSessionInputSchema>;
export type StartSessionInput = z.infer<typeof startSessionInputSchema>;
export type SessionStartOutcome = z.infer<typeof sessionStartOutcomeSchema>;
export type ArchiveSessionInput = z.infer<typeof archiveSessionInputSchema>;
export type RestoreSessionInput = z.infer<typeof restoreSessionInputSchema>;
export type SessionStatusChange = z.infer<typeof sessionStatusChangeSchema>;
export type SessionStatusChanges = z.infer<typeof sessionStatusChangesSchema>;
export type SessionTitleChange = z.infer<typeof sessionTitleChangeSchema>;
export type AgentInstruction = z.infer<typeof agentInstructionSchema>;
export type SessionAdditionKind = z.infer<typeof sessionAdditionKindSchema>;
export type SessionAdditionPart = z.infer<typeof sessionAdditionPartSchema>;
export type SessionAdditions = z.infer<typeof sessionAdditionsSchema>;
export type SessionScreenInput = z.infer<typeof sessionScreenInputSchema>;
export type SessionScreen = z.infer<typeof sessionScreenSchema>;
export type SessionScreenKept = z.infer<typeof sessionScreenKeptSchema>;
