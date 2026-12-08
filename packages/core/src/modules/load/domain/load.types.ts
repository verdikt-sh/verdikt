const LOAD_SUBJECTS = ["app", "repo", "task"] as const;

const LOAD_PARTS = ["all", "session", "script", "container", "other"] as const;

export type LoadSubject = (typeof LOAD_SUBJECTS)[number];

export type LoadPart = (typeof LOAD_PARTS)[number];

export interface LoadGroupKey {
  subject: LoadSubject;
  subjectId: string;
  part: LoadPart;
}

export interface LoadSample {
  cpu: number;
  memoryBytes: number;
}

export interface LoadFigures {
  cpuMedian: number;
  cpuPeak: number;
  memoryMedian: number;
  memoryPeak: number;
}

export interface MinuteSummary extends LoadFigures {
  samples: number;
}

export interface HourSummary extends LoadFigures {
  minutes: number;
}

export interface LoadGroupSamples {
  group: LoadGroupKey;
  samples: LoadSample[];
}

export type MinuteSamples = Map<string, LoadGroupSamples>;

export function groupKeyOf(group: LoadGroupKey): string {
  return `${group.subject}/${group.subjectId}/${group.part}`;
}

export interface LoadContainer {
  id: string;
  composeWorkingDir: string | null;
  composeConfigFiles: string[];
  bindSources: string[];
  publicPorts: number[];
}

export interface CpuTime {
  cpuNs: number;
}

function isSubject(value: string): value is LoadSubject {
  return LOAD_SUBJECTS.some((subject) => subject === value);
}

function isPart(value: string): value is LoadPart {
  return LOAD_PARTS.some((part) => part === value);
}

export function readGroupKey(row: {
  subject: string;
  subjectId: string;
  part: string;
}): LoadGroupKey | null {
  return isSubject(row.subject) && isPart(row.part)
    ? { subject: row.subject, subjectId: row.subjectId, part: row.part }
    : null;
}
