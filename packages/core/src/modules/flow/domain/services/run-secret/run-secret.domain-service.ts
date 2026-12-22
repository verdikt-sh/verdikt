import { Injectable } from "@nestjs/common";
import type { VersionedJson } from "@repo/core/libs/json/versioned-json";
import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";
import { MASK } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";

export interface RunSecretValue {
  name: string | null;
  value: string;
}

export type Mask = (text: string) => string;

export type MaskWith = (values: readonly RunSecretValue[]) => Mask;

@Injectable()
export class RunSecretDomainService {
  public maskedOutputs(
    outputs: Readonly<Record<string, string>>,
    mask: Mask,
  ): Record<string, string> {
    return Object.fromEntries(
      Object.entries(outputs).map(([key, one]) => [key, mask(one)]),
    );
  }

  public hiddenItem(value: ItemValue, mask: Mask | null): ItemValue {
    if (mask === null) {
      return MASK;
    }
    if (typeof value === "string") {
      return mask(value);
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [
        key,
        this.maskedLeaf(one, mask),
      ]),
    );
  }

  public originalOf<Value>(
    json: VersionedJson<Value>,
    { original, stored }: { original: string; stored: Value },
  ): Value {
    try {
      return json.parse(original);
    } catch {
      return stored;
    }
  }

  private maskedLeaf(value: unknown, mask: Mask): unknown {
    if (typeof value === "string") {
      return mask(value);
    }
    if (Array.isArray(value)) {
      return value.map((one: unknown) => this.maskedLeaf(one, mask));
    }
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, one]) => [
          key,
          this.maskedLeaf(one, mask),
        ]),
      );
    }
    return value;
  }
}
