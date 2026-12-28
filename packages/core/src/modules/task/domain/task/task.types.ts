export type TaskState = "on" | "off";

export interface TaskFacts {
  orgId: string;
  owner: string;
  mine: boolean;
  title: string;
  repoName: string;
  listed: boolean;
}
