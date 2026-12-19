import { isReachedSafely } from "@repo/core/libs/url/safe-origin";
import { SECRET_NAME_PATTERN } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  MCP_SERVER_NAME,
  MCP_SERVER_NAME_PROBLEM,
  type McpDeclarations,
  type McpServer,
  type McpSource,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { parseDocument } from "yaml";
import { z } from "zod";

const YAML_NOT_VALID = "The YAML is not valid.";

function reachedSafely(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && isReachedSafely(parsed);
}

const serverSchema = z
  .strictObject({
    url: z
      .string()
      .trim()
      .refine(reachedSafely, "a remote server is reached over https://")
      .nullable()
      .default(null),
    command: z.string().trim().min(1).nullable().default(null),
    args: z.array(z.string()).nullable().default(null),
    secrets: z
      .array(
        z
          .string()
          .trim()
          .regex(
            SECRET_NAME_PATTERN,
            "a secret is named like an environment variable, such as SENTRY_TOKEN",
          ),
      )
      .refine(
        (names) => new Set(names).size === names.length,
        "a server names each secret once",
      )
      .nullable()
      .default(null),
  })
  .superRefine((server, context) => {
    if (server.url !== null && server.command !== null) {
      context.addIssue({
        code: "custom",
        message: "a server has a url: or a command:, not both",
      });
    } else if (server.url === null && server.command === null) {
      context.addIssue({
        code: "custom",
        message: "a server has a url: or a command:",
      });
    } else if (
      server.url !== null &&
      (server.args !== null || server.secrets !== null)
    ) {
      context.addIssue({
        code: "custom",
        message:
          server.secrets === null
            ? "a remote server takes no args:"
            : "a remote server signs in and takes no secrets:",
      });
    }
  });

const declarationsSchema = z.strictObject({
  servers: z
    .record(
      z.string().regex(MCP_SERVER_NAME, MCP_SERVER_NAME_PROBLEM),
      serverSchema,
    )
    .default({}),
});

function problemOf(error: z.ZodError): string {
  const [issue] = error.issues;
  const path = (issue?.path ?? []).map(String).join(".");
  const message =
    issue?.code === "unrecognized_keys"
      ? `Unrecognized key: "${issue.keys.join('", "')}"`
      : issue?.code === "invalid_key"
        ? (issue.issues[0]?.message ?? issue.message)
        : (issue?.message ?? "invalid");
  return path === "" ? message : `${path}: ${message}`;
}

export function declarationsOf(
  text: string,
  { origin, root, file }: McpSource,
): McpDeclarations {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    return { servers: [], problem: YAML_NOT_VALID };
  }
  const parsed = declarationsSchema.safeParse(document.toJS() ?? {});
  if (!parsed.success) {
    return { servers: [], problem: problemOf(parsed.error) };
  }
  const servers = Object.entries(parsed.data.servers).map(
    ([name, server]): McpServer =>
      server.url === null
        ? {
            kind: "local",
            name,
            origin,
            root,
            file,
            command: server.command ?? "",
            args: server.args ?? [],
            secrets: server.secrets ?? [],
          }
        : { kind: "remote", name, origin, url: server.url },
  );
  return { servers, problem: null };
}
