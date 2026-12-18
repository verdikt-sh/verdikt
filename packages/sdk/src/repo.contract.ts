import { oc } from "@orpc/contract";
import { z } from "zod";

export const repoSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  firstName: z.string(),
  startingRef: z
    .strictObject({
      ref: z.string(),
      isBaseRef: z.boolean(),
    })
    .nullable(),
});

export const repoListSchema = z.strictObject({
  repos: z.array(repoSchema),
});

export const addedRepoSchema = repoSchema.nullable();

export const repoContract = {
  list: oc.output(repoListSchema),
  add: oc.output(addedRepoSchema),
};

export type Repo = z.infer<typeof repoSchema>;
export type RepoList = z.infer<typeof repoListSchema>;
export type AddedRepo = z.infer<typeof addedRepoSchema>;
