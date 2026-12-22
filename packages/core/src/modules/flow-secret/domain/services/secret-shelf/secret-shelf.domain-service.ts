import { Injectable } from "@nestjs/common";
import {
  type FlowSecret,
  MAX_RETIRED_VALUES,
  MIN_SECRET_LENGTH,
  SECRET_NAME_PATTERN,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";

export interface SecretChange {
  name: string;
  value: string;
  flows: string[] | null;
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

@Injectable()
export class SecretShelfDomainService {
  public set(shelf: SecretShelf, change: SecretChange): ShelfChange {
    const refused = this.refusalOf(change);
    if (refused !== null) {
      return { refused, shelf: null };
    }
    const { name, value, flows, at } = change;
    const before = this.find(shelf, name);
    const replaced = before !== null && before.value !== value;
    const secret: FlowSecret = {
      name,
      value,
      flows: flows === null ? null : [...new Set(flows)].toSorted(),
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
    use: { names: readonly string[]; at: Date },
  ): SecretShelf {
    const { names, at } = use;
    return {
      ...shelf,
      secrets: shelf.secrets.map((secret) =>
        names.includes(secret.name) ? { ...secret, usedAt: at } : secret,
      ),
    };
  }

  public accessOf(
    shelf: SecretShelf,
    { name, flow }: { name: string; flow: string },
  ): SecretAccess {
    const secret = this.find(shelf, name);
    if (secret === null) {
      return "not-kept";
    }
    return secret.flows === null || secret.flows.includes(flow)
      ? "kept"
      : "limited";
  }

  public find(shelf: SecretShelf, name: string): FlowSecret | null {
    return shelf.secrets.find((secret) => secret.name === name) ?? null;
  }

  private refusalOf({
    name,
    value,
    flows,
  }: SecretChange): SecretRefusal | null {
    if (!SECRET_NAME_PATTERN.test(name)) {
      return "name";
    }
    if (value.length < MIN_SECRET_LENGTH) {
      return "short";
    }
    if (flows?.length === 0) {
      return "flows";
    }
    return null;
  }
}
