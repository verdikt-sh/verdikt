import { Injectable } from "@nestjs/common";
import {
  FOR_EVERY_SPACE,
  type FlowSecret,
  MAX_RETIRED_VALUES,
  MIN_SECRET_LENGTH,
  SECRET_NAME_PATTERN,
  type SecretKey,
  type SecretReader,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";

export interface SecretChange {
  space: string | null;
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

function retiring(retired: readonly string[], value: string): string[] {
  const kept = retired.filter((old) => old !== value);
  return [value, ...kept].slice(0, MAX_RETIRED_VALUES);
}

function named(names: readonly string[]): string[] {
  return [...new Set(names)].toSorted();
}

function isKey(secret: FlowSecret, { space, name }: SecretKey): boolean {
  return secret.space === space && secret.name === name;
}

function rankOf(space: string | null): number {
  if (space === null) {
    return 0;
  }
  return space === FOR_EVERY_SPACE ? 1 : 2;
}

@Injectable()
export class SecretShelfDomainService {
  public spacesInOrder(left: string | null, right: string | null): number {
    return (
      rankOf(left) - rankOf(right) || (left ?? "").localeCompare(right ?? "")
    );
  }

  private inOrder(left: FlowSecret, right: FlowSecret): number {
    return (
      this.spacesInOrder(left.space, right.space) ||
      left.name.localeCompare(right.name)
    );
  }

  public set(shelf: SecretShelf, change: SecretChange): ShelfChange {
    const refused = this.refusalOf(change);
    if (refused !== null) {
      return { refused, shelf: null };
    }
    const { space, name, value, flows, tools, at } = change;
    const before = this.find(shelf, { space, name });
    const replaced = before !== null && before.value !== value;
    const secret: FlowSecret = {
      space,
      name,
      value,
      flows: flows === null ? null : named(flows),
      tools: named(tools),
      setAt: before?.setAt ?? at,
      replacedAt: replaced ? at : (before?.replacedAt ?? null),
      usedAt: before?.usedAt ?? null,
    };
    const others = shelf.secrets.filter(
      (kept) => !isKey(kept, { space, name }),
    );
    return {
      refused: null,
      shelf: {
        ...shelf,
        secrets: [...others, secret].toSorted((left, right) =>
          this.inOrder(left, right),
        ),
        retired: replaced
          ? retiring(shelf.retired, before.value)
          : shelf.retired.filter((old) => old !== value),
      },
    };
  }

  public forget(shelf: SecretShelf, key: SecretKey): SecretShelf {
    const before = this.find(shelf, key);
    if (before === null) {
      return shelf;
    }
    return {
      ...shelf,
      secrets: shelf.secrets.filter((kept) => !isKey(kept, key)),
      retired: retiring(shelf.retired, before.value),
    };
  }

  public used(
    shelf: SecretShelf,
    use: { space: string | null; names: readonly string[]; at: Date },
  ): SecretShelf {
    const { space, names, at } = use;
    const read = new Set(
      names.map((name) => this.readable(shelf, { space, name })),
    );
    return {
      ...shelf,
      secrets: shelf.secrets.map((secret) =>
        read.has(secret) ? { ...secret, usedAt: at } : secret,
      ),
    };
  }

  public spread(
    shelf: SecretShelf,
    spaces: readonly (string | null)[],
  ): SecretShelf {
    if (shelf.bySpace) {
      return shelf;
    }
    return {
      ...shelf,
      bySpace: true,
      secrets: spaces
        .flatMap((space) =>
          shelf.secrets.map((secret) => ({ ...secret, space })),
        )
        .toSorted((left, right) => this.inOrder(left, right)),
    };
  }

  public accessOf(
    shelf: SecretShelf,
    { reader, ...key }: SecretKey & { reader: SecretReader },
  ): SecretAccess {
    const secret = this.readable(shelf, key);
    if (secret === null) {
      return "not-kept";
    }
    if (secret.flows === null) {
      return "kept";
    }
    const allowed = reader.kind === "flow" ? secret.flows : secret.tools;
    return allowed.includes(reader.name) ? "kept" : "limited";
  }

  public find(shelf: SecretShelf, key: SecretKey): FlowSecret | null {
    return shelf.secrets.find((secret) => isKey(secret, key)) ?? null;
  }

  public readable(
    shelf: SecretShelf,
    { space, name }: SecretKey,
  ): FlowSecret | null {
    return (
      this.readableIn(shelf, space).find((secret) => secret.name === name) ??
      null
    );
  }

  public readableIn(shelf: SecretShelf, space: string | null): FlowSecret[] {
    const own = shelf.secrets.filter((secret) => secret.space === space);
    const owned = new Set(own.map(({ name }) => name));
    return [
      ...own,
      ...shelf.secrets.filter(
        (secret) => secret.space === FOR_EVERY_SPACE && !owned.has(secret.name),
      ),
    ];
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
