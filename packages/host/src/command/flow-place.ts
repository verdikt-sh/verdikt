import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { RepoHere } from "@repo/host/command/repo-here";
import type { NewFlowLevel } from "@repo/sdk";

export interface FlowPlaceOptions {
  readonly repo: string | null;
  readonly personal: boolean;
}

export interface FlowPlace {
  readonly repoId: string | null;
  readonly level: NewFlowLevel;
}

export async function flowPlace(
  at: RunnerPlace,
  { repo, personal }: FlowPlaceOptions,
): Promise<FlowPlace> {
  if (personal && repo !== null) {
    throw mistyped(
      "A personal flow is of no repo: give --personal or --repo, not both.",
      "verdikt help flow",
    );
  }
  const repos = new RepoHere(at);
  if (!personal) {
    return { repoId: (await repos.named(repo)).id, level: "project" };
  }
  return { repoId: null, level: "personal" };
}
