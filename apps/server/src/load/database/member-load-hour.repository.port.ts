import type { loadMachineSchema } from "@repo/server-contract/load.contract";
import { z } from "zod";

import type {
  RowDeletion,
  RowPrune,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";

export const MEMBER_LOAD_HOUR_REPOSITORY = Symbol(
  "MEMBER_LOAD_HOUR_REPOSITORY",
);

type LoadMachine = z.infer<typeof loadMachineSchema>;

export interface MemberLoadHour {
  memberId: string;
  deviceId: string;
  hour: Date;
  subject: string;
  subjectKey: string;
  part: string;
  repoName: string | null;
  repoRemote: string | null;
  taskId: string | null;
  cpuMedian: number;
  cpuPeak: number;
  memoryMedian: number;
  memoryPeak: number;
  minutes: number;
  versions: string[];
  commits: string[];
  skills: string[];
  flows: string[];
  machine: LoadMachine;
  createdAt: Date;
}

export interface MemberLoadHourRepositoryPort {
  insertMany(hours: readonly MemberLoadHour[]): Promise<number>;
  stored(): Promise<StoredSize>;
  shares(): Promise<StoredShare[]>;
  leaving(prune: RowPrune): Promise<StoredSize>;
  deleteLeaving(prune: RowDeletion): Promise<void>;
}
