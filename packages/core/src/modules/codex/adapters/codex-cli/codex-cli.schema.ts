import { z } from "zod";

const text = z.string().nullable().catch(null);

export const bundledModelsSchema = z.object({
  models: z.array(
    z.object({
      slug: z.string().min(1),
      display_name: z.string().min(1),
      description: text,
      visibility: z.string().catch("hide"),
      supported_reasoning_levels: z
        .array(z.object({ effort: z.string() }))
        .catch([]),
      service_tiers: z.array(z.object({ id: z.string() })).catch([]),
      default_service_tier: text,
    }),
  ),
});

export const hooksListAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    data: z.array(
      z.object({
        hooks: z.array(
          z.object({
            key: z.string().min(1),
            command: text,
            source: text,
            currentHash: z.string().min(1),
          }),
        ),
      }),
    ),
  }),
});

export const skillsAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    data: z.array(
      z.object({
        skills: z.array(
          z.object({
            name: z.string().min(1),
            description: text,
            path: z.string(),
            scope: z.string(),
            enabled: z.boolean().catch(true),
          }),
        ),
      }),
    ),
  }),
});

const names = z.array(z.string()).catch([]);

const shellEnvironmentSchema = z
  .object({
    inherit: text,
    exclude: names,
    include_only: names,
    set: z.record(z.string(), z.string()).catch({}),
  })
  .nullable()
  .catch(null);

export type ShellEnvironmentAnswer = z.infer<typeof shellEnvironmentSchema>;

export const configAnswerSchema = z.object({
  id: z.number(),
  result: z.object({
    config: z.object({
      developer_instructions: z.string().nullish(),
      model: text,
      service_tier: text,
      sandbox_mode: text,
      default_permissions: text,
      model_provider: text,
      openai_base_url: text,
      chatgpt_base_url: text,
      cli_auth_credentials_store: text,
      sandbox_workspace_write: z
        .object({
          writable_roots: names,
          network_access: z.boolean().catch(false),
        })
        .nullable()
        .catch(null),
      shell_environment_policy: shellEnvironmentSchema,
      projects: z.record(z.string(), z.object({ trust_level: text })).catch({}),
    }),
  }),
});

export const accountAnswerSchema = z.object({
  id: z.number(),
  result: z.object({ requiresOpenaiAuth: z.boolean() }),
});

export const answerIdSchema = z.object({ id: z.number() });
