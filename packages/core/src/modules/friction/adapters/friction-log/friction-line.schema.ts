import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

export const frictionLineSchema = z.object({
  id: z.string().min(1),
  reportedAt: z.iso.datetime(),
  sentence: z.string().min(1),
  taskId: z.string().min(1),
  sessionId: z.string().min(1),
  orgId: z.string().min(1).nullable(),
  owner: z.string().min(1),
  repo: z.object({ name: z.string(), remote: z.string().nullable() }),
  model: z.string().min(1).nullable(),
  claudeCodeVersion: z.string().nullable(),
  agent: z.string().min(1).optional(),
  agentVersion: z.string().nullable().optional(),
});

export type FrictionLine = z.infer<typeof frictionLineSchema>;

export const FRICTION_LINE_JSON = versionedJson(frictionLineSchema);
