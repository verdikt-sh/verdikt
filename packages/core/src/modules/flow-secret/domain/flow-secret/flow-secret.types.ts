export const SECRET_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/u;

export const MIN_SECRET_LENGTH = 8;

export const MAX_RETIRED_VALUES = 50;

export const SECRET_PLACES = ["keychain", "file"] as const;

export type SecretPlace = (typeof SECRET_PLACES)[number];

export const FOR_EVERY_SPACE = "*";

export interface FlowSecret {
  space: string | null;
  name: string;
  value: string;
  flows: string[] | null;
  tools: string[];
  setAt: Date;
  replacedAt: Date | null;
  usedAt: Date | null;
}

export interface SecretReader {
  kind: "flow" | "tool";
  name: string;
}

export interface SecretShelf {
  secrets: FlowSecret[];
  retired: string[];
  startedAgainAt: Date | null;
  bySpace: boolean;
}

export interface SecretKey {
  space: string | null;
  name: string;
}

export const EMPTY_SHELF: SecretShelf = {
  secrets: [],
  retired: [],
  startedAgainAt: null,
  bySpace: true,
};
