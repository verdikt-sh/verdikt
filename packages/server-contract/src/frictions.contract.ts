import { z } from "zod";

import { serverProcedure } from "./access.js";

export const FRICTION_SENTENCE_LONGEST = 1000;

export const FRICTIONS_PER_REPORT = 100;

const idSchema = z.string().min(1).max(200);

export const reportedFrictionSchema = z.object({
  id: idSchema,
  reportedAt: z.iso.datetime({ offset: true }),
  sentence: z.string().min(1).max(FRICTION_SENTENCE_LONGEST),
  taskId: idSchema,
  sessionId: idSchema,
  repo: z.object({
    name: z.string().max(500),
    remote: z.string().min(1).max(2000).nullable(),
  }),
  model: z.string().max(200).nullable(),
  claudeCodeVersion: z.string().min(1).max(100).nullable(),
  agent: z.string().min(1).max(100).nullable().optional(),
  agentVersion: z.string().min(1).max(100).nullable().optional(),
});

export const frictionsReportInputSchema = z.object({
  frictions: z.array(reportedFrictionSchema).min(1).max(FRICTIONS_PER_REPORT),
});

export const frictionsStoredSchema = z.object({
  stored: z.number().int().min(0),
});

export const frictionsContract = {
  report: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/frictions" })
    .input(frictionsReportInputSchema)
    .output(frictionsStoredSchema),
};

export type ReportedFriction = z.infer<typeof reportedFrictionSchema>;

export type FrictionsReportInput = z.infer<typeof frictionsReportInputSchema>;

export type FrictionsStored = z.infer<typeof frictionsStoredSchema>;
