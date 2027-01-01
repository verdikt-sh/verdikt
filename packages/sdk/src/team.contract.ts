import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  documentBytesSchema,
  documentKindSchema,
  fileReadSchema,
} from "./document.contract.js";
import { runStatusSchema } from "./flow-run-step.js";
import { taskDoneSchema, taskSchema } from "./task.contract.js";

export const boardMemberSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  you: z.boolean(),
});

export const activityFlowSchema = z.strictObject({
  name: z.string().nullable(),
  personal: z.boolean(),
  status: runStatusSchema,
  step: z.string().nullable(),
  round: z.number().int().nonnegative(),
  index: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  paused: z.boolean(),
});

export const taskActivitySchema = z.strictObject({
  flow: activityFlowSchema.nullable(),
  sessions: z.number().int().nonnegative(),
  working: z.number().int().nonnegative(),
  needsInput: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  unread: z.number().int().nonnegative(),
});

export const cardDocumentsSchema = z.strictObject({
  count: z.number().int().nonnegative(),
  awayBytes: z.number().int().nonnegative(),
  isLoading: z.boolean(),
  keptUntil: z.iso.datetime().nullable(),
  isPinned: z.boolean(),
});

export const cardSchema = z.strictObject({
  taskId: z.string().min(1),
  memberId: z.string().min(1),
  title: z.string(),
  documents: cardDocumentsSchema,
  changedAt: z.iso.datetime(),
  activity: taskActivitySchema.nullable(),
});

export const boardSchema = z.strictObject({
  members: z.array(boardMemberSchema),
  cards: z.array(cardSchema),
  next: z.number().int().nonnegative(),
});

export const boardChangeSchema = z.strictObject({
  members: z.array(boardMemberSchema).nullable(),
  cards: z.array(cardSchema),
  removed: z.array(z.string().min(1)),
  next: z.number().int().nonnegative(),
});

export const memberTaskSchema = z.strictObject({
  taskId: z.string().min(1),
  title: z.string(),
  repoName: z.string(),
  repoRemote: z.string().nullable(),
  branch: z.string().nullable(),
  createdAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable(),
});

export const memberDocumentCopyStateSchema = z.strictObject({
  isAway: z.boolean(),
  isLoading: z.boolean(),
  keptUntil: z.iso.datetime().nullable(),
  isPinned: z.boolean(),
});

export const memberDocumentSchema = z.strictObject({
  id: z.string().min(1),
  path: z.string().min(1),
  kind: documentKindSchema,
  size: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  openComments: z.number().int().nonnegative(),
  title: z.string().nullable(),
  excerpt: z.string().nullable(),
  keeping: memberDocumentCopyStateSchema.nullable(),
});

export const memberTaskViewSchema = z
  .strictObject({
    task: memberTaskSchema,
    member: z.strictObject({ id: z.string().min(1), name: z.string() }),
    activity: taskActivitySchema.nullable(),
    documents: z.array(memberDocumentSchema),
    next: z.number().int().nonnegative(),
  })
  .nullable();

export const watchBoardInputSchema = z.object({
  after: z.number().int().nonnegative(),
});

export const memberTaskInputSchema = z.object({
  taskId: z.string().min(1),
});

export const watchMemberTaskInputSchema = z.object({
  taskId: z.string().min(1),
  after: z.number().int().nonnegative(),
});

export const readMemberDocumentInputSchema = z.object({
  taskId: z.string().min(1),
  path: z.string().min(1).max(1024),
});

export const memberDocumentPathInputSchema = readMemberDocumentInputSchema
  .extend({ taskId: z.uuid() })
  .strict();

export const memberDocumentPathSchema = z.strictObject({
  path: z.string().nullable(),
});

export const pickUpInputSchema = z.strictObject({
  taskId: z.uuid(),
  repoId: z.string().min(1).nullable(),
});

export const pickUpRepoInputSchema = z.strictObject({
  taskId: z.uuid(),
});

export const pickUpRepoSchema = z.strictObject({
  repo: z.strictObject({ id: z.string().min(1), name: z.string() }).nullable(),
  settled: z.boolean(),
});

export const putDownInputSchema = z.strictObject({
  taskId: z.uuid(),
});

export const warmTaskInputSchema = z.strictObject({
  taskId: z.uuid(),
});

export const warmedTaskSchema = z.strictObject({
  downloaded: z.number().int().nonnegative(),
  away: z.number().int().nonnegative(),
});

export const teamContract = {
  board: oc.output(boardSchema),
  watchBoard: oc
    .input(watchBoardInputSchema)
    .output(eventIterator(boardChangeSchema)),
  task: oc.input(memberTaskInputSchema).output(memberTaskViewSchema),
  watchTask: oc
    .input(watchMemberTaskInputSchema)
    .output(eventIterator(memberTaskViewSchema)),
  warmTask: oc.input(warmTaskInputSchema).output(warmedTaskSchema),
  readDocument: oc.input(readMemberDocumentInputSchema).output(fileReadSchema),
  readDocumentBytes: oc
    .input(readMemberDocumentInputSchema)
    .output(documentBytesSchema),
  documentPath: oc
    .input(memberDocumentPathInputSchema)
    .output(memberDocumentPathSchema),
  pickUpRepo: oc.input(pickUpRepoInputSchema).output(pickUpRepoSchema),
  pickUp: oc.input(pickUpInputSchema).output(taskSchema),
  putDown: oc.input(putDownInputSchema).output(taskDoneSchema),
};

export type Board = z.infer<typeof boardSchema>;
export type BoardChange = z.infer<typeof boardChangeSchema>;
export type BoardMember = z.infer<typeof boardMemberSchema>;
export type ActivityFlow = z.infer<typeof activityFlowSchema>;
export type Card = z.infer<typeof cardSchema>;
export type CardDocuments = z.infer<typeof cardDocumentsSchema>;
export type MemberDocument = z.infer<typeof memberDocumentSchema>;
export type MemberDocumentCopyState = z.infer<
  typeof memberDocumentCopyStateSchema
>;
export type MemberDocumentPath = z.infer<typeof memberDocumentPathSchema>;
export type MemberDocumentPathInput = z.infer<
  typeof memberDocumentPathInputSchema
>;
export type MemberTask = z.infer<typeof memberTaskSchema>;
export type MemberTaskInput = z.infer<typeof memberTaskInputSchema>;
export type MemberTaskView = z.infer<typeof memberTaskViewSchema>;
export type TaskActivity = z.infer<typeof taskActivitySchema>;
export type PickUpInput = z.infer<typeof pickUpInputSchema>;
export type PutDownInput = z.infer<typeof putDownInputSchema>;
export type PickUpRepo = z.infer<typeof pickUpRepoSchema>;
export type PickUpRepoInput = z.infer<typeof pickUpRepoInputSchema>;
export type ReadMemberDocumentInput = z.infer<
  typeof readMemberDocumentInputSchema
>;
export type WarmTaskInput = z.infer<typeof warmTaskInputSchema>;
export type WarmedTask = z.infer<typeof warmedTaskSchema>;
export type WatchBoardInput = z.infer<typeof watchBoardInputSchema>;
export type WatchMemberTaskInput = z.infer<typeof watchMemberTaskInputSchema>;
