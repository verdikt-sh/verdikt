import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

const PLAIN_VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

export interface UpdateVersionProps {
  numbers: readonly [number, number, number];
}

export class UpdateVersionVO extends ValueObject<UpdateVersionProps> {
  public static parse(text: string): UpdateVersionVO | null {
    const match = PLAIN_VERSION.exec(text);
    return match === null
      ? null
      : new UpdateVersionVO({
          numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
        });
  }

  public isAbove(other: UpdateVersionVO): boolean {
    for (const [index, number] of this.props.numbers.entries()) {
      const theirs = other.props.numbers[index] ?? 0;
      if (number !== theirs) {
        return number > theirs;
      }
    }
    return false;
  }

  public override toString(): string {
    return this.props.numbers.join(".");
  }

  protected validate(): void {
    return undefined;
  }
}
