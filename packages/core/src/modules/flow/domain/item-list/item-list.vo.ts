import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface ItemListProps {
  text: string;
}

type Fill = (text: string) => string;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function filledIn(written: unknown, fill: Fill): unknown {
  if (typeof written === "string") {
    return fill(written);
  }
  if (Array.isArray(written)) {
    return written.map((one: unknown) => filledIn(one, fill));
  }
  return isRecord(written)
    ? Object.fromEntries(
        Object.entries(written).map(([key, value]) => [
          key,
          filledIn(value, fill),
        ]),
      )
    : written;
}

export class ItemListVO extends ValueObject<ItemListProps> {
  public filledWith(fill: Fill): ItemListVO {
    const list = this.jsonList();
    return new ItemListVO({
      text:
        list === null
          ? fill(this.props.text)
          : JSON.stringify(filledIn(list, fill)),
    });
  }

  public items(): ItemValue[] {
    const list = this.jsonList();
    if (list === null) {
      return this.props.text
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line !== "");
    }
    return list.map((one): ItemValue => {
      if (typeof one === "string") {
        return one;
      }
      return isRecord(one) ? one : JSON.stringify(one);
    });
  }

  protected validate(): void {
    return undefined;
  }

  private jsonList(): unknown[] | null {
    const { text } = this.props;
    if (!text.trim().startsWith("[")) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}
