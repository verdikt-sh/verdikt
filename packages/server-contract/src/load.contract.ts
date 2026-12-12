import { z } from "zod";

import { serverProcedure } from "./access.js";

export const LOAD_HOURS_LARGEST_BATCH = 500;

export const LOAD_NAME_LONGEST = 500;

export const LOAD_NAMES_MOST = 100;

export const LOAD_CHIP_LONGEST = 200;

export const LOAD_OS_LONGEST = 100;

export const LOAD_KIND_LONGEST = 32;

const nameSchema = z.string().max(LOAD_NAME_LONGEST);

const namesSchema = z.array(nameSchema).max(LOAD_NAMES_MOST);

export const loadMachineSchema = z.object({
  chip: z.string().max(LOAD_CHIP_LONGEST),
  cores: z.number().int().min(0),
  memoryBytes: z.number().int().min(0),
  os: z.string().max(LOAD_OS_LONGEST),
  osVersion: z.string().max(LOAD_OS_LONGEST),
});

export const loadHourRowSchema = z.object({
  hour: z.iso.datetime(),
  subject: z.string().min(1).max(LOAD_KIND_LONGEST),
  subjectKey: z.string().max(200),
  part: z.string().min(1).max(LOAD_KIND_LONGEST),
  repoName: nameSchema.nullable(),
  repoRemote: nameSchema.nullable(),
  taskId: z.string().max(200).nullable(),
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryMedian: z.number().int().min(0),
  memoryPeak: z.number().int().min(0),
  minutes: z.number().int().min(0).max(60),
  versions: namesSchema,
  commits: namesSchema,
  skills: namesSchema,
  flows: namesSchema,
  machine: loadMachineSchema,
});

export const loadHoursInputSchema = z.object({
  rows: z.array(loadHourRowSchema).max(LOAD_HOURS_LARGEST_BATCH),
});

export const loadHoursStoredSchema = z.object({
  stored: z.number().int().min(0),
});

export const loadSharingInputSchema = z.object({ shares: z.boolean() });

export const loadContract = {
  putHours: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/load/hours" })
    .input(loadHoursInputSchema)
    .output(loadHoursStoredSchema),
  share: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/load/sharing" })
    .input(loadSharingInputSchema)
    .output(z.object({})),
};

export type LoadHourRow = z.infer<typeof loadHourRowSchema>;

export type LoadHoursInput = z.infer<typeof loadHoursInputSchema>;

export type LoadHoursStored = z.infer<typeof loadHoursStoredSchema>;

export type LoadSharingInput = z.infer<typeof loadSharingInputSchema>;
