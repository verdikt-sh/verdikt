import { oc } from "@orpc/contract";
import { z } from "zod";

export const branchRefSchema = z
  .string()
  .max(1024)
  .regex(
    /^(?!.*(?:\.\.|\/\/|\/\.|\/$))refs\/(?:heads|remotes)\/[^\s~^:?*[\\]+$/u,
  );

export const startRefSchema = branchRefSchema.nullable().default(null);

export const startAskSchema = z.object({
  startRef: startRefSchema,
  taskId: z.uuid().nullable().default(null),
});

export const startBranchSchema = z.strictObject({
  ref: z.string(),
  name: z.string(),
});

export const repoSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  firstName: z.string(),
  root: z.string(),
  startBranch: startBranchSchema.nullable(),
});

export const repoListSchema = z.strictObject({
  repos: z.array(repoSchema),
});

export const addedRepoSchema = repoSchema.nullable();

export const addRepoFolderInputSchema = z.strictObject({
  path: z.string().min(1).max(4096),
});

export const disconnectRepoInputSchema = z.strictObject({ repoId: z.uuid() });

export const repoDoneSchema = z.null();

export const listBranchesInputSchema = z.strictObject({ repoId: z.uuid() });

export const repoBranchSchema = z.strictObject({
  ref: z.string(),
  name: z.string(),
  place: z.enum(["remote", "local"]),
  isDefault: z.boolean(),
  checkedOut: z.boolean(),
});

export const branchListSchema = z.strictObject({
  branches: z.array(repoBranchSchema),
});

export const chooseStartBranchInputSchema = z.strictObject({
  repoId: z.uuid(),
  ref: branchRefSchema,
});

export const fetchAheadInputSchema = z.strictObject({
  repoId: z.uuid(),
  startRef: startRefSchema,
});

export const taskStartInputSchema = z.strictObject({
  repoId: z.uuid(),
  taskId: z.uuid(),
});

export const taskStartSchema = z.strictObject({
  startRef: branchRefSchema.nullable(),
});

export const repoContract = {
  list: oc.output(repoListSchema),
  add: oc.output(addedRepoSchema),
  addFolder: oc.input(addRepoFolderInputSchema).output(repoSchema),
  disconnect: oc.input(disconnectRepoInputSchema).output(repoDoneSchema),
  branches: oc.input(listBranchesInputSchema).output(branchListSchema),
  taskStart: oc.input(taskStartInputSchema).output(taskStartSchema),
  startFrom: oc.input(chooseStartBranchInputSchema).output(repoDoneSchema),
  fetchAhead: oc.input(fetchAheadInputSchema).output(repoDoneSchema),
};

export type Repo = z.infer<typeof repoSchema>;
export type StartBranch = z.infer<typeof startBranchSchema>;
export type RepoBranch = z.infer<typeof repoBranchSchema>;
export type BranchList = z.infer<typeof branchListSchema>;
export type TaskStartInput = z.infer<typeof taskStartInputSchema>;
export type TaskStart = z.infer<typeof taskStartSchema>;
export type ListBranchesInput = z.infer<typeof listBranchesInputSchema>;
export type ChooseStartBranchInput = z.infer<
  typeof chooseStartBranchInputSchema
>;
export type FetchAheadInput = z.infer<typeof fetchAheadInputSchema>;
export type RepoList = z.infer<typeof repoListSchema>;
export type AddedRepo = z.infer<typeof addedRepoSchema>;
export type AddRepoFolderInput = z.infer<typeof addRepoFolderInputSchema>;
export type DisconnectRepoInput = z.infer<typeof disconnectRepoInputSchema>;
export type RepoDone = z.infer<typeof repoDoneSchema>;
