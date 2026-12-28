import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-((?:[0-9A-Za-z-]+)(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC = /^\d+$/;

export interface ReleaseVersionProps {
  core: readonly [number, number, number];
  preRelease: readonly string[];
}

function compareIdentifiers(left: string, right: string): number {
  const leftNumeric = NUMERIC.test(left);
  const rightNumeric = NUMERIC.test(right);
  if (leftNumeric && rightNumeric) {
    return Number(left) - Number(right);
  }
  if (leftNumeric !== rightNumeric) {
    return leftNumeric ? -1 : 1;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

export class ReleaseVersionVO extends ValueObject<ReleaseVersionProps> {
  public static parse(text: string): ReleaseVersionVO | null {
    const match = VERSION.exec(text);
    if (match === null) {
      return null;
    }
    const [, major, minor, patch, preRelease] = match;
    return new ReleaseVersionVO({
      core: [Number(major), Number(minor), Number(patch)],
      preRelease: preRelease === undefined ? [] : preRelease.split("."),
    });
  }

  public isAbove(other: ReleaseVersionVO): boolean {
    return this.compare(other) > 0;
  }

  public override toString(): string {
    const core = this.props.core.join(".");
    return this.props.preRelease.length === 0
      ? core
      : `${core}-${this.props.preRelease.join(".")}`;
  }

  protected validate(): void {
    return undefined;
  }

  private compare(other: ReleaseVersionVO): number {
    for (const [index, part] of this.props.core.entries()) {
      const otherPart = other.props.core[index] ?? 0;
      if (part !== otherPart) {
        return part - otherPart;
      }
    }
    const mine = this.props.preRelease;
    const theirs = other.props.preRelease;
    if (mine.length === 0 || theirs.length === 0) {
      return theirs.length - mine.length;
    }
    for (const [index, identifier] of mine.entries()) {
      const otherIdentifier = theirs[index];
      if (otherIdentifier === undefined) {
        return 1;
      }
      const order = compareIdentifiers(identifier, otherIdentifier);
      if (order !== 0) {
        return order;
      }
    }
    return mine.length - theirs.length;
  }
}
