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

export const agentFilesInputSchema = z.strictObject({ repoId: z.uuid() });

export const agentFilesSchema = z.strictObject({
  files: z.array(
    z.strictObject({ path: z.string(), lines: z.number().int().nonnegative() }),
  ),
});

export const openAgentFileInputSchema = z.strictObject({
  repoId: z.uuid(),
  path: z.string().min(1),
});

export const agentFileOpenedSchema = z.strictObject({
  name: z.string(),
  shown: z.string(),
});

export const repoContract = {
  list: oc.output(repoListSchema),
  add: oc.output(addedRepoSchema),
  disconnect: oc.input(disconnectRepoInputSchema).output(repoDoneSchema),
  branches: oc.input(listBranchesInputSchema).output(branchListSchema),
  startFrom: oc.input(chooseStartBranchInputSchema).output(repoDoneSchema),
  agentFiles: oc.input(agentFilesInputSchema).output(agentFilesSchema),
  openAgentFile: oc
    .input(openAgentFileInputSchema)
    .output(agentFileOpenedSchema),
};

export type Repo = z.infer<typeof repoSchema>;
export type StartBranch = z.infer<typeof startBranchSchema>;
export type RepoBranch = z.infer<typeof repoBranchSchema>;
export type BranchList = z.infer<typeof branchListSchema>;
export type ListBranchesInput = z.infer<typeof listBranchesInputSchema>;
export type ChooseStartBranchInput = z.infer<
  typeof chooseStartBranchInputSchema
>;
export type RepoList = z.infer<typeof repoListSchema>;
export type AddedRepo = z.infer<typeof addedRepoSchema>;
export type DisconnectRepoInput = z.infer<typeof disconnectRepoInputSchema>;
export type RepoDone = z.infer<typeof repoDoneSchema>;
export type AgentFilesInput = z.infer<typeof agentFilesInputSchema>;
export type AgentFiles = z.infer<typeof agentFilesSchema>;
export type OpenAgentFileInput = z.infer<typeof openAgentFileInputSchema>;
export type AgentFileOpened = z.infer<typeof agentFileOpenedSchema>;
