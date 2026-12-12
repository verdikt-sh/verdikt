export interface LoadFigures {
  cpuMedian: number;
  cpuPeak: number;
  memoryPeak: number;
}

export interface MemberLoadSharing {
  memberId: string;
  name: string | null;
  state: "shares" | "does-not-share" | "unknown";
  lastHour: Date | null;
}

interface TaskLoad extends LoadFigures {
  taskId: string;
  title: string;
  repo: string;
}

interface RepoLoad extends LoadFigures {
  repo: string;
}

interface VersionLoad extends LoadFigures {
  version: string;
  hours: number;
}

interface CommitLoad extends LoadFigures {
  commit: string;
  hours: number;
  lastSeenAt: Date;
}

export interface GetLoadInsightsResponseDto {
  sharing: MemberLoadSharing[];
  tasks: TaskLoad[];
  repos: RepoLoad[];
  byVersion: VersionLoad[];
  byCommit: CommitLoad[];
}
