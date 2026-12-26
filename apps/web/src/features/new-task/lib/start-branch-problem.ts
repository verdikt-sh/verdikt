import type { FlowDetail, Repo } from "@repo/sdk";

import { MESSAGES, messageOf } from "~/lib/messages";

type Started = Pick<Repo, "startBranch"> | null;

export function branchGoneOf(
  repo: Started,
  { branchGone }: { branchGone: boolean },
): string | null {
  return branchGone && repo !== null && repo.startBranch !== null
    ? messageOf("REPO.NAMED_BRANCH_GONE", { branch: repo.startBranch.name })
        .text
    : null;
}

export function flowMissingOf(
  { flowId, failed }: { flowId: FlowDetail["id"]; failed: boolean },
  home: Started,
): string {
  if (failed) {
    return MESSAGES["FLOWS.NOT_LOADED"].text;
  }
  const branch = home?.startBranch?.name;
  return branch === undefined
    ? MESSAGES["FLOW.NOT_FOUND"].text
    : messageOf("FLOW_FORM.NOT_ON_BRANCH", {
        flow: `/${flowId.split(":").at(-1) ?? ""}`,
        branch,
      }).text;
}
