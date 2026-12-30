import { Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  type FlowSecret,
  MAX_RETIRED_VALUES,
  SECRET_NAME_PATTERN,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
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

const detailsV2Schema = detailsV1Schema.extend({
  tools: z.array(z.string()),
});

const detailsSchema = detailsV2Schema.extend({
  space: z.string().min(1).nullable(),
});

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

const shelfBySpaceSchema = shelfSchema.extend({ bySpace: z.boolean() });

function waitingForSpaces<Shelf extends { secrets: object[] }>(shelf: Shelf) {
  return {
    ...shelf,
    bySpace: false,
    secrets: shelf.secrets.map((secret: Shelf["secrets"][number]) => ({
      ...secret,
      space: null,
    })),
  };
}

const DETAILS_JSON = versionedJson(
  shelfSchema.extend({ secrets: z.array(detailsV1Schema) }),
)
  .nextVersion(
    shelfSchema.extend({ secrets: z.array(detailsV2Schema) }),
    withNoTool,
  )
  .nextVersion(
    shelfBySpaceSchema.extend({ secrets: z.array(detailsSchema) }),
    waitingForSpaces,
  );

const SHELF_JSON = versionedJson(
  shelfSchema.extend({
    secrets: z.array(detailsV1Schema.extend(valueSchema.shape)),
  }),
)
  .nextVersion(
    shelfSchema.extend({
      secrets: z.array(detailsV2Schema.extend(valueSchema.shape)),
    }),
    withNoTool,
  )
  .nextVersion(
    shelfBySpaceSchema.extend({
      secrets: z.array(detailsSchema.extend(valueSchema.shape)),
    }),
    waitingForSpaces,
  );

type ShelfDetails = ReturnType<typeof DETAILS_JSON.parse>;

const FILE_HEADER = [
  "# Verdikt flow secrets, in plain text, readable by you only (0600).",
  "# This computer has no keyring, so Verdikt keeps them here, as you agreed.",
  "# Change them in Verdikt, Settings, in the section of their organisation, Personal or All organizations. Each NAME=value line is a secret.",
  "# Lines before any [organisation] line are Personal; lines after one belong to that organisation.",
  "# Lines after [*] are kept for every organisation and Personal, which each read their own of the same name first.",
];

const DETAILS_PREFIX = "# verdikt ";
const ASSIGNMENT = new RegExp(
  `^(${SECRET_NAME_PATTERN.source.slice(1, -1)})=(.*)$`,
  "u",
);
const SPACE_LINE = /^\[([^\]\s]+)\]$/u;

function spaceLine(space: string | null): string[] {
  return space === null ? [] : [`[${space}]`];
}

function storedDetails({
  space,
  name,
  flows,
  tools,
  setAt,
  replacedAt,
  usedAt,
}: FlowSecret): SecretDetails {
  return { space, name, flows, tools, setAt, replacedAt, usedAt };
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
  public constructor(private readonly shelves: SecretShelfDomainService) {}

  public toKeychain(shelf: SecretShelf): string {
    return SHELF_JSON.stringify({
      secrets: shelf.secrets.map((secret) => ({
        ...storedDetails(secret),
        value: secret.value,
      })),
      retired: shelf.retired,
      startedAgainAt: shelf.startedAgainAt,
      bySpace: shelf.bySpace,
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
      bySpace: shelf.bySpace,
    });
    const spaces = [
      ...new Set(shelf.secrets.map(({ space }) => space)),
    ].toSorted((left, right) => this.shelves.spacesInOrder(left, right));
    const lines = spaces.flatMap((space) => [
      ...spaceLine(space),
      ...shelf.secrets
        .filter((secret) => secret.space === space)
        .map(({ name, value }) => `${name}=${JSON.stringify(value)}`),
    ]);
    return [...FILE_HEADER, `${DETAILS_PREFIX}${details}`, ...lines, ""].join(
      "\n",
    );
  }

  public fromFile(text: string, at: Date): SecretShelf | null {
    const lines = text.split(/\r?\n/u);
    const values = new Map<
      string,
      { space: string | null; name: string; value: string }
    >();
    let details: ShelfDetails = {
      secrets: [],
      retired: [],
      startedAgainAt: null,
      bySpace: true,
    };
    let space: string | null = null;
    for (const line of lines) {
      if (line.startsWith(DETAILS_PREFIX)) {
        try {
          details = DETAILS_JSON.parse(line.slice(DETAILS_PREFIX.length));
        } catch {
          return null;
        }
        continue;
      }
      const opened = SPACE_LINE.exec(line.trim());
      if (opened?.[1] !== undefined) {
        space = opened[1];
        continue;
      }
      const assignment = ASSIGNMENT.exec(line.trim());
      const value = assignment === null ? null : valueOf(assignment[2] ?? "");
      const name = assignment?.[1];
      if (name !== undefined && value !== null) {
        values.set(JSON.stringify([space, name]), { space, name, value });
      }
    }
    return {
      bySpace: details.bySpace,
      secrets: [...values.values()].map(({ space: owner, name, value }) => {
        const known = details.secrets.find(
          (secret) => secret.space === owner && secret.name === name,
        );
        return {
          space: owner,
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
