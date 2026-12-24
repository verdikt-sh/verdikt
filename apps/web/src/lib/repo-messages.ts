export type RepoCode =
  | "REPO.NOT_ADDED"
  | "REPO.NOT_DISCONNECTED"
  | "REPOS.LOADING"
  | "REPOS.NOT_LOADED";

export const REPO_MESSAGES = {
  "REPO.NOT_ADDED": { text: "The repository could not be added." },
  "REPO.NOT_DISCONNECTED": {
    text: "The repository could not be disconnected.",
  },
  "REPOS.LOADING": { text: "Loading repositories…" },
  "REPOS.NOT_LOADED": {
    text: "Repositories could not be loaded",
    action: "Try again",
  },
} as const satisfies Record<RepoCode, { text: string; action?: string }>;
