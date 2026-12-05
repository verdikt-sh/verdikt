import { z } from "zod";

export const FRICTION_LINE_VERSION = 1;

export const frictionLineSchema = z.object({
  v: z.literal(FRICTION_LINE_VERSION),
  id: z.string().min(1),
  reportedAt: z.iso.datetime(),
  sentence: z.string().min(1),
  taskId: z.string().min(1),
  sessionId: z.string().min(1),
  orgId: z.string().min(1).nullable(),
  owner: z.string().min(1),
  repo: z.object({ name: z.string(), remote: z.string().nullable() }),
  model: z.string().min(1),
  claudeCodeVersion: z.string().nullable(),
});

export type FrictionLine = z.infer<typeof frictionLineSchema>;
