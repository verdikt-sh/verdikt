import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

export type ToolValueType = "text" | "number" | "choice" | "file" | "switch";

export type ToolValueMismatch =
  | "not-an-option"
  | "not-a-switch"
  | "not-a-number"
  | "out-of-range";

interface ToolInputValue {
  input: {
    type: ToolValueType;
    options: readonly string[];
    min: number | null;
    max: number | null;
  };
  written: string;
}

const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/u;

export class ToolInputValueVO extends ValueObject<ToolInputValue> {
  public mismatch(): ToolValueMismatch | null {
    const {
      input: { type, options, min, max },
      written,
    } = this.props;
    if (type === "choice") {
      return options.includes(written) ? null : "not-an-option";
    }
    if (type === "switch") {
      return written === "true" || written === "false" ? null : "not-a-switch";
    }
    if (type !== "number") {
      return null;
    }
    if (!NUMBER.test(written)) {
      return "not-a-number";
    }
    const number = Number(written);
    return (min !== null && number < min) || (max !== null && number > max)
      ? "out-of-range"
      : null;
  }

  protected validate(): void {}
}
