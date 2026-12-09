import type {
  LOAD_MACHINE,
  LOAD_PARTS,
  LOAD_SUBJECTS,
} from "@repo/core/modules/load/domain/load.catalog";
import type { z } from "zod";

export type LoadSubject = (typeof LOAD_SUBJECTS)[number];

export type LoadPart = (typeof LOAD_PARTS)[number];

export type LoadMachine = z.infer<typeof LOAD_MACHINE>;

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

export interface LoadMinuteFigures extends LoadFigures {
  samples: number;
}

export interface RollUpFigures extends LoadFigures {
  minutes: number;
}

export interface LoadGroupSamples {
  group: LoadGroupKey;
  samples: LoadSample[];
}

export type MinuteSamples = Map<string, LoadGroupSamples>;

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
