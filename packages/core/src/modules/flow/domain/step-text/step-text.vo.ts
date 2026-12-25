import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";

const DROPPED_ARGUMENTS = /(?<![ \t])[ \t]*(?:\$ARGUMENTS[ \t]*)+/gu;
const SPACE = /[ \t]/u;
const SPACED_ON_BOTH_SIDES = /^[ \t][\s\S]*[ \t]$/u;
const OPENING_SIGN = /[\s([{"'`“‘«]/u;
const CLOSING_SIGN = /[\s)\]}"'`”’»,.;:!?]/u;

export interface StepTextProps {
  args: string | null;
  argument: string;
}

export class StepTextVO extends ValueObject<StepTextProps> {
  public resolved(resolve: (written: string) => string): string {
    const { args, argument } = this.props;
    if (args === null) {
      return argument;
    }
    if (argument === "") {
      return resolve(
        args.replaceAll(DROPPED_ARGUMENTS, (dropped, start: number) =>
          this.spaceLeftBy(dropped, {
            before: args.charAt(start - 1),
            after: args.charAt(start + dropped.length),
          }),
        ),
      ).trim();
    }
    return args
      .split(LAUNCH_TEXT_PLACEHOLDER)
      .map((written) => resolve(written))
      .join(argument)
      .trim();
  }

  protected validate(): void {}

  private spaceLeftBy(
    dropped: string,
    { before, after }: { before: string; after: string },
  ): string {
    const isBetweenWords =
      SPACED_ON_BOTH_SIDES.test(dropped) ||
      (SPACE.test(dropped) &&
        !OPENING_SIGN.test(before) &&
        !CLOSING_SIGN.test(after));
    return isBetweenWords ? " " : "";
  }
}
