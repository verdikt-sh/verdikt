import { Injectable } from "@nestjs/common";
import {
  type FlowSecret,
  MAX_RETIRED_VALUES,
  MIN_SECRET_LENGTH,
  SECRET_NAME_PATTERN,
  type SecretReader,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";

export interface SecretChange {
  name: string;
  value: string;
  flows: string[] | null;
  tools: string[];
  at: Date;
}

export type SecretRefusal = "name" | "short" | "flows";

export type ShelfChange =
  | { refused: null; shelf: SecretShelf }
  | { refused: SecretRefusal; shelf: null };

export type SecretAccess = "kept" | "limited" | "not-kept";

const TOLD_EVERY_MS = 60 * 60_000;

function isWorthTelling(usedAt: Date | null, at: Date): boolean {
  const since = usedAt === null ? null : at.getTime() - usedAt.getTime();
  return since === null || since < 0 || since >= TOLD_EVERY_MS;
}

function retiring(retired: readonly string[], value: string): string[] {
  const kept = retired.filter((old) => old !== value);
  return [value, ...kept].slice(0, MAX_RETIRED_VALUES);
}

function named(names: readonly string[]): string[] {
  return [...new Set(names)].toSorted();
}

@Injectable()
export class SecretShelfDomainService {
  public set(shelf: SecretShelf, change: SecretChange): ShelfChange {
    const refused = this.refusalOf(change);
    if (refused !== null) {
      return { refused, shelf: null };
    }
    const { name, value, flows, tools, at } = change;
    const before = this.find(shelf, name);
    const replaced = before !== null && before.value !== value;
    const secret: FlowSecret = {
      name,
      value,
      flows: flows === null ? null : named(flows),
      tools: named(tools),
      setAt: before?.setAt ?? at,
      replacedAt: replaced ? at : (before?.replacedAt ?? null),
      usedAt: before?.usedAt ?? null,
    };
    const others = shelf.secrets.filter((kept) => kept.name !== name);
    return {
      refused: null,
      shelf: {
        ...shelf,
        secrets: [...others, secret].toSorted((left, right) =>
          left.name.localeCompare(right.name),
        ),
        retired: replaced
          ? retiring(shelf.retired, before.value)
          : shelf.retired.filter((old) => old !== value),
      },
    };
  }

  public forget(shelf: SecretShelf, name: string): SecretShelf {
    const before = this.find(shelf, name);
    if (before === null) {
      return shelf;
    }
    return {
      ...shelf,
      secrets: shelf.secrets.filter((kept) => kept.name !== name),
      retired: retiring(shelf.retired, before.value),
    };
  }

  public used(
    shelf: SecretShelf,
    { names, at }: { names: readonly string[]; at: Date },
  ): SecretShelf | null {
    const told = shelf.secrets.filter(
      ({ name, usedAt }) => names.includes(name) && isWorthTelling(usedAt, at),
    );
    return told.length === 0
      ? null
      : {
          ...shelf,
          secrets: shelf.secrets.map((secret) =>
            told.includes(secret) ? { ...secret, usedAt: at } : secret,
          ),
        };
  }

  public accessOf(
    shelf: SecretShelf,
    { name, reader }: { name: string; reader: SecretReader },
  ): SecretAccess {
    const secret = this.find(shelf, name);
    if (secret === null) {
      return "not-kept";
    }
    if (secret.flows === null) {
      return "kept";
    }
    const allowed = reader.kind === "flow" ? secret.flows : secret.tools;
    return allowed.includes(reader.name) ? "kept" : "limited";
  }

  public find(shelf: SecretShelf, name: string): FlowSecret | null {
    return shelf.secrets.find((secret) => secret.name === name) ?? null;
  }

  private refusalOf({
    name,
    value,
    flows,
    tools,
  }: SecretChange): SecretRefusal | null {
    if (!SECRET_NAME_PATTERN.test(name)) {
      return "name";
    }
    if (value.length < MIN_SECRET_LENGTH) {
      return "short";
    }
    if (flows === null ? tools.length > 0 : flows.length + tools.length === 0) {
      return "flows";
    }
    return null;
  }
}
