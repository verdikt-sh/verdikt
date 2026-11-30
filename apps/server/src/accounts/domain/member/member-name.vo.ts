import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { MEMBER_NAME_LENGTH } from "@repo/server-contract/account.contract";

export interface MemberNameProps {
  value: string;
}

function capitalized(word: string): string {
  return `${word.charAt(0).toLocaleUpperCase("en")}${word.slice(1).toLocaleLowerCase("en")}`;
}

export class MemberNameVO extends ValueObject<MemberNameProps> {
  public static from(typed: string): MemberNameVO {
    return new MemberNameVO({ value: typed.trim() });
  }

  public static fromEmail(email: string): MemberNameVO {
    const local = email.split("@")[0]?.split("+")[0] ?? "";
    const words = local.split(/[._-]+/).filter((word) => word !== "");
    const value = words.map((word) => capitalized(word)).join(" ");
    const name = value === "" ? email : value;
    return new MemberNameVO({ value: name.slice(0, MEMBER_NAME_LENGTH.max) });
  }

  public get value(): string {
    return this.props.value;
  }

  protected validate(props: MemberNameProps): void {
    if (props.value.trim() === "") {
      throw new ArgumentInvalidException("A member has a name");
    }
    if (props.value.length > MEMBER_NAME_LENGTH.max) {
      throw new ArgumentInvalidException(
        `A member's name holds at most ${MEMBER_NAME_LENGTH.max} characters`,
      );
    }
  }
}
