import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { fileReadSchema } from "./document.contract.js";
import { createTaskInputSchema, taskSchema } from "./task.contract.js";

export const boardMemberSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  you: z.boolean(),
});

export const cardSchema = z.strictObject({
  taskId: z.string().min(1),
  memberId: z.string().min(1),
  title: z.string(),
  documents: z.number().int().nonnegative(),
  openComments: z.number().int().nonnegative(),
  changedAt: z.iso.datetime(),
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

export const memberDocumentSchema = z.strictObject({
  id: z.string().min(1),
  path: z.string().min(1),
  size: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  openComments: z.number().int().nonnegative(),
  title: z.string().nullable(),
  excerpt: z.string().nullable(),
});

export const memberTaskViewSchema = z
  .strictObject({
    task: memberTaskSchema,
    member: z.strictObject({ id: z.string().min(1), name: z.string() }),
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

export const startMemberSessionInputSchema = createTaskInputSchema.extend({
  memberTaskId: z.string().min(1),
});

export const sharedFolderSchema = z.strictObject({
  taskId: z.string().min(1),
  memberTaskId: z.string().min(1),
  memberName: z.string(),
});

export const sharedFoldersSchema = z.strictObject({
  folders: z.array(sharedFolderSchema),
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
  readDocument: oc.input(readMemberDocumentInputSchema).output(fileReadSchema),
  documentPath: oc
    .input(memberDocumentPathInputSchema)
    .output(memberDocumentPathSchema),
  startSession: oc.input(startMemberSessionInputSchema).output(taskSchema),
  sharedFolders: oc.output(sharedFoldersSchema),
};

export type Board = z.infer<typeof boardSchema>;
export type BoardChange = z.infer<typeof boardChangeSchema>;
export type BoardMember = z.infer<typeof boardMemberSchema>;
export type Card = z.infer<typeof cardSchema>;
export type MemberDocument = z.infer<typeof memberDocumentSchema>;
export type MemberDocumentPath = z.infer<typeof memberDocumentPathSchema>;
export type MemberDocumentPathInput = z.infer<
  typeof memberDocumentPathInputSchema
>;
export type MemberTask = z.infer<typeof memberTaskSchema>;
export type MemberTaskInput = z.infer<typeof memberTaskInputSchema>;
export type MemberTaskView = z.infer<typeof memberTaskViewSchema>;
export type ReadMemberDocumentInput = z.infer<
  typeof readMemberDocumentInputSchema
>;
export type SharedFolder = z.infer<typeof sharedFolderSchema>;
export type SharedFolders = z.infer<typeof sharedFoldersSchema>;
export type StartMemberSessionInput = z.infer<
  typeof startMemberSessionInputSchema
>;
export type WatchBoardInput = z.infer<typeof watchBoardInputSchema>;
export type WatchMemberTaskInput = z.infer<typeof watchMemberTaskInputSchema>;
