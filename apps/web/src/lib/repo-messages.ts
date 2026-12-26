export type RepoCode =
  | "REPO.NOT_ADDED"
  | "REPO.NOT_DISCONNECTED"
  | "REPO.BRANCH_NOT_CHOSEN"
  | "REPO.NAMED_BRANCH_GONE"
  | "BRANCHES.LOADING"
  | "BRANCHES.NOT_LOADED"
  | "LAUNCH_SCRIPT.NOT_READ"
  | "LAUNCH_SCRIPT.NOT_USED"
  | "REPOS.LOADING"
  | "REPOS.NOT_LOADED";

export const REPO_MESSAGES = {
  "REPO.NOT_ADDED": { text: "The repository could not be added." },
  "REPO.NOT_DISCONNECTED": {
    text: "The repository could not be disconnected.",
  },
  "REPO.BRANCH_NOT_CHOSEN": { text: "The branch could not be chosen." },
  "REPO.NAMED_BRANCH_GONE": {
    text: "{branch} no longer exists. Pick another branch under Start from.",
  },
  "BRANCHES.LOADING": { text: "Loading branches…" },
  "BRANCHES.NOT_LOADED": { text: "The branches could not be loaded." },
  "LAUNCH_SCRIPT.NOT_READ": {
    text: "Could not be read",
    action: "Try again",
  },
  "LAUNCH_SCRIPT.NOT_USED": { text: "Not used in your checkout" },
  "REPOS.LOADING": { text: "Loading repositories…" },
  "REPOS.NOT_LOADED": {
    text: "Repositories could not be loaded",
    action: "Try again",
  },
} as const satisfies Record<RepoCode, { text: string; action?: string }>;
