import { Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  type FlowSecret,
  MAX_RETIRED_VALUES,
  SECRET_NAME_PATTERN,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { z } from "zod";

const dateSchema = z.union([
  z.date(),
  z.iso.datetime().transform((text) => new Date(text)),
]);

const detailsV1Schema = z.object({
  name: z.string().regex(SECRET_NAME_PATTERN),
  flows: z.array(z.string()).nullable(),
  setAt: dateSchema,
  replacedAt: dateSchema.nullable(),
  usedAt: dateSchema.nullable(),
});

const detailsSchema = detailsV1Schema.extend({ tools: z.array(z.string()) });

const valueSchema = z.object({ value: z.string() });

type SecretDetails = z.output<typeof detailsSchema>;

const shelfSchema = z.object({
  retired: z.array(z.string()).max(MAX_RETIRED_VALUES),
  startedAgainAt: dateSchema.nullable().default(null),
});

function withNoTool<Shelf extends { secrets: object[] }>(shelf: Shelf) {
  return {
    ...shelf,
    secrets: shelf.secrets.map((secret: Shelf["secrets"][number]) => ({
      ...secret,
      tools: [],
    })),
  };
}

const DETAILS_JSON = versionedJson(
  shelfSchema.extend({ secrets: z.array(detailsV1Schema) }),
).nextVersion(
  shelfSchema.extend({ secrets: z.array(detailsSchema) }),
  withNoTool,
);

const SHELF_JSON = versionedJson(
  shelfSchema.extend({
    secrets: z.array(detailsV1Schema.extend(valueSchema.shape)),
  }),
).nextVersion(
  shelfSchema.extend({
    secrets: z.array(detailsSchema.extend(valueSchema.shape)),
  }),
  withNoTool,
);

type ShelfDetails = ReturnType<typeof DETAILS_JSON.parse>;

const FILE_HEADER = [
  "# Verdikt flow secrets, in plain text, readable by you only (0600).",
  "# This computer has no keyring, so Verdikt keeps them here, as you agreed.",
  "# Change them in Verdikt, Settings > Secrets. Each NAME=value line is a secret.",
];

const DETAILS_PREFIX = "# verdikt ";
const ASSIGNMENT = new RegExp(
  `^(${SECRET_NAME_PATTERN.source.slice(1, -1)})=(.*)$`,
  "u",
);

function storedDetails({
  name,
  flows,
  tools,
  setAt,
  replacedAt,
  usedAt,
}: FlowSecret): SecretDetails {
  return { name, flows, tools, setAt, replacedAt, usedAt };
}

function valueOf(raw: string): string | null {
  if (!raw.startsWith('"')) {
    return raw;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

@Injectable()
export class SecretShelfTextService {
  public toKeychain(shelf: SecretShelf): string {
    return SHELF_JSON.stringify({
      secrets: shelf.secrets.map((secret) => ({
        ...storedDetails(secret),
        value: secret.value,
      })),
      retired: shelf.retired,
      startedAgainAt: shelf.startedAgainAt,
    });
  }

  public fromKeychain(text: string): SecretShelf | null {
    try {
      return SHELF_JSON.parse(text);
    } catch {
      return null;
    }
  }

  public toFile(shelf: SecretShelf): string {
    const details = DETAILS_JSON.stringify({
      secrets: shelf.secrets.map(storedDetails),
      retired: shelf.retired,
      startedAgainAt: shelf.startedAgainAt,
    });
    const lines = shelf.secrets.map(
      ({ name, value }) => `${name}=${JSON.stringify(value)}`,
    );
    return [...FILE_HEADER, `${DETAILS_PREFIX}${details}`, ...lines, ""].join(
      "\n",
    );
  }

  public fromFile(text: string, at: Date): SecretShelf | null {
    const lines = text.split(/\r?\n/u);
    const values = new Map<string, string>();
    let details: ShelfDetails = {
      secrets: [],
      retired: [],
      startedAgainAt: null,
    };
    for (const line of lines) {
      if (line.startsWith(DETAILS_PREFIX)) {
        try {
          details = DETAILS_JSON.parse(line.slice(DETAILS_PREFIX.length));
        } catch {
          return null;
        }
        continue;
      }
      const assignment = ASSIGNMENT.exec(line.trim());
      const value = assignment === null ? null : valueOf(assignment[2] ?? "");
      if (assignment?.[1] !== undefined && value !== null) {
        values.set(assignment[1], value);
      }
    }
    return {
      secrets: [...values].map(([name, value]) => {
        const known = details.secrets.find((secret) => secret.name === name);
        return {
          name,
          value,
          flows: known?.flows ?? null,
          tools: known?.tools ?? [],
          setAt: known?.setAt ?? at,
          replacedAt: known?.replacedAt ?? null,
          usedAt: known?.usedAt ?? null,
        };
      }),
      retired: details.retired,
      startedAgainAt: details.startedAgainAt,
    };
  }
}
