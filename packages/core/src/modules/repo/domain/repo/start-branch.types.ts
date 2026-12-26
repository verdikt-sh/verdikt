export interface StartBranch {
  ref: string;
  name: string;
}

const BRANCH_FOLDERS = /^refs\/(?:heads|remotes)\//u;

export function startBranchOf(ref: string | null): StartBranch | null {
  return ref === null ? null : { ref, name: ref.replace(BRANCH_FOLDERS, "") };
}
