import { closestWord } from "@repo/core/libs/spelling/closest-word";
import { SECRET_NAME_PATTERN } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  AskField,
  FlowInput,
  InputType,
  OutputDeclaration,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  ASK_FIELD_TYPES,
  INPUT_TYPES,
  OUTCOME_OUTPUT,
  OUTPUT_TYPES,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  ARGUMENTS_INPUT,
  VALUE_NAME,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ScriptPathDomainService } from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import {
  MCP_SERVER_NAME,
  MCP_SERVER_NAME_PROBLEM,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  AGENT_NAMES,
  type AgentName,
} from "@repo/core/modules/session/session.service";
import { z } from "zod";

const scriptPaths = new ScriptPathDomainService();

export const SECRET_REFRESH_PROBLEM =
  "a secret output is never shown, so it has nothing to refresh";

const outputFields = {
  type: z.enum(OUTPUT_TYPES),
  required: z.boolean().default(false),
  secret: z.boolean().default(false),
  refresh: z.string().trim().min(1).nullable().default(null),
  show: z.boolean().default(true),
};

const outputSchema = z
  .strictObject(outputFields)
  .transform((output, context) => {
    if (output.refresh === null) {
      return output;
    }
    if (output.secret) {
      context.addIssue({
        code: "custom",
        message: SECRET_REFRESH_PROBLEM,
        path: ["refresh"],
      });
      return z.NEVER;
    }
    const { path, problem } = scriptPaths.normalised(output.refresh);
    if (problem !== null) {
      context.addIssue({ code: "custom", message: problem, path: ["refresh"] });
      return z.NEVER;
    }
    return { ...output, refresh: path };
  });

export const outputsSchema = z
  .record(
    z.string().regex(VALUE_NAME, "an output name is letters, digits and _"),
    outputSchema,
  )
  .transform((outputs): OutputDeclaration[] =>
    Object.entries(outputs).map(([key, output]) => ({ key, ...output })),
  )
  .nullable()
  .default(null);

const scalarText = z
  .union([z.string(), z.number(), z.boolean()])
  .transform(String);

const inputFields = {
  type: z.union([
    z.enum(INPUT_TYPES),
    z.array(z.enum(INPUT_TYPES)).min(1, "an input has a type"),
  ]),
  required: z.boolean().default(false),
  default: scalarText.nullable().default(null),
  label: z.string().trim().min(1).nullable().default(null),
  description: z.string().trim().min(1).nullable().default(null),
  options: z.array(scalarText).default([]),
  many: z.boolean().default(false),
  min: z.number().nullable().default(null),
  max: z.number().nullable().default(null),
  suggest: z.string().trim().min(1).nullable().default(null),
  strict: z.boolean().default(false),
  secret: z.boolean().default(false),
};

function skillInputProblem({
  types,
  secret,
}: {
  types: readonly InputType[];
  secret: boolean;
}): { key: string; message: string } | null {
  if (types.length > 1) {
    return { key: "type", message: "a skill input takes no other type" };
  }
  return secret
    ? {
        key: "secret",
        message: "a skill input is not secret: the run shows the skill it runs",
      }
    : null;
}

const inputSchema = z
  .strictObject(inputFields)
  .transform(({ type, ...input }, context) => {
    const types = [...new Set(typeof type === "string" ? [type] : type)];
    if (types.includes("choice") && input.options.length === 0) {
      context.addIssue({
        code: "custom",
        message: "a choice input lists its options:",
        path: ["options"],
      });
      return z.NEVER;
    }
    const problem = types.includes("skill")
      ? skillInputProblem({ types, secret: input.secret })
      : null;
    if (problem !== null) {
      context.addIssue({
        code: "custom",
        message: problem.message,
        path: [problem.key],
      });
      return z.NEVER;
    }
    if (input.suggest === null) {
      return { ...input, types };
    }
    const { path, problem: wrongPath } = scriptPaths.normalised(input.suggest);
    if (wrongPath !== null) {
      context.addIssue({
        code: "custom",
        message: wrongPath,
        path: ["suggest"],
      });
      return z.NEVER;
    }
    return { ...input, types, suggest: path };
  });

export const inputsSchema = z
  .record(
    z.string().regex(VALUE_NAME, "an input name is letters, digits and _"),
    inputSchema,
  )
  .prefault({})
  .transform((inputs, context): FlowInput[] => {
    if (ARGUMENTS_INPUT in inputs) {
      context.addIssue({
        code: "custom",
        message: `${ARGUMENTS_INPUT} is the text after /name, not an input`,
        path: [ARGUMENTS_INPUT],
      });
      return z.NEVER;
    }
    return Object.entries(inputs).map(([name, input]) => ({ name, ...input }));
  });

const askFieldSchema = z
  .strictObject({
    type: z.enum(ASK_FIELD_TYPES).default("text"),
    label: z.string().trim().min(1).nullable().default(null),
    required: z.boolean().default(false),
    options: z.array(scalarText).default([]),
  })
  .refine((field) => field.type !== "choice" || field.options.length > 0, {
    message: "a choice field lists its options:",
    path: ["options"],
  });

export const askFieldsSchema = z
  .record(
    z.string().regex(VALUE_NAME, "a field name is letters, digits and _"),
    askFieldSchema,
  )
  .prefault({})
  .transform((fields, context): AskField[] => {
    if (OUTCOME_OUTPUT in fields) {
      context.addIssue({
        code: "custom",
        message: `${OUTCOME_OUTPUT} is the button the answer picks, not a field`,
        path: [OUTCOME_OUTPUT],
      });
      return z.NEVER;
    }
    return Object.entries(fields).map(([name, field]) => ({ name, ...field }));
  });

export const INPUT_KEYS: readonly string[] = Object.keys(inputFields);

export const OUTPUT_KEYS: readonly string[] = Object.keys(outputFields);

export const SECRETS_KEY = "secrets";

export const AGENT_SECRETS_PROBLEM =
  "an agent step never gets a secret: give its tool the secret instead";

export const MCP_KEY = "mcp";

export const mcpSchema = z
  .array(z.string().trim().regex(MCP_SERVER_NAME, MCP_SERVER_NAME_PROBLEM))
  .refine(
    (names) => new Set(names).size === names.length,
    "an MCP server is named once",
  )
  .default([]);

export const FULL_REASON = "full-reason";

function unknownAgentReason(name: string): string {
  const closest = closestWord(name, AGENT_NAMES);
  const hint = closest === null ? "" : ` Did you mean \`${closest}\`?`;
  return `Unknown agent \`${name}\`.${hint} Agents: ${AGENT_NAMES.join(", ")}.`;
}

export const agentSchema = z
  .string()
  .trim()
  .min(1)
  .transform((name, context): AgentName => {
    const agent = AGENT_NAMES.find((known) => known === name);
    if (agent === undefined) {
      const reason = unknownAgentReason(name);
      context.addIssue({
        code: "custom",
        message: reason,
        params: { problem: FULL_REASON, reason },
      });
      return z.NEVER;
    }
    return agent;
  })
  .nullable()
  .default(null);

export const secretsSchema = z
  .array(
    z
      .string()
      .trim()
      .regex(
        SECRET_NAME_PATTERN,
        "a secret is named like an environment variable, such as SLACK_BOT_TOKEN",
      ),
  )
  .refine(
    (names) => new Set(names).size === names.length,
    "a step names each secret once",
  )
  .default([]);
