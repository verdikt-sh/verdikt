import { z } from "zod";

export const dockerConfigSchema = z.object({
  currentContext: z.string().optional(),
});

export const dockerContextMetaSchema = z.object({
  Endpoints: z.object({
    docker: z.object({ Host: z.string() }),
  }),
});

export const containerListSchema = z.array(
  z.object({
    Id: z.string(),
    Labels: z.record(z.string(), z.string()).nullish(),
    Mounts: z
      .array(z.object({ Type: z.string(), Source: z.string().optional() }))
      .nullish(),
    Ports: z.array(z.object({ PublicPort: z.number().optional() })).nullish(),
  }),
);

export const containerStatsSchema = z.object({
  cpu_stats: z.object({
    cpu_usage: z.object({ total_usage: z.number() }),
  }),
  memory_stats: z.object({
    usage: z.number().optional(),
    stats: z.record(z.string(), z.number()).optional(),
  }),
});

export type ContainerListAnswer = z.infer<typeof containerListSchema>;

export type ContainerStatsAnswer = z.infer<typeof containerStatsSchema>;
