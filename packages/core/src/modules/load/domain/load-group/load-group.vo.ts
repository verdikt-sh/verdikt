import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  LOAD_PARTS,
  LOAD_SUBJECTS,
} from "@repo/core/modules/load/domain/load.catalog";
import type {
  LoadGroupKey,
  LoadPart,
  LoadSubject,
} from "@repo/core/modules/load/domain/load.types";

export interface StoredLoadGroup {
  subject: string;
  subjectId: string;
  part: string;
}

function isSubject(value: string): value is LoadSubject {
  return LOAD_SUBJECTS.some((subject) => subject === value);
}

function isPart(value: string): value is LoadPart {
  return LOAD_PARTS.some((part) => part === value);
}

export class LoadGroupVO extends ValueObject<StoredLoadGroup> {
  public static ofTimedKey(
    key: string,
  ): { at: Date; group: LoadGroupVO } | null {
    const [at, subject, ...rest] = key.split("/");
    const part = rest.pop();
    const time = at === undefined ? Number.NaN : Date.parse(at);
    return subject === undefined ||
      subject === "" ||
      part === undefined ||
      part === "" ||
      Number.isNaN(time)
      ? null
      : {
          at: new Date(time),
          group: new LoadGroupVO({ subject, subjectId: rest.join("/"), part }),
        };
  }

  public get stored(): StoredLoadGroup {
    return { ...this.props };
  }

  public key(): string {
    return `${this.props.subject}/${this.props.subjectId}/${this.props.part}`;
  }

  public timedKey(at: Date): string {
    return `${at.toISOString()}/${this.key()}`;
  }

  public known(): LoadGroupKey | null {
    const { subject, subjectId, part } = this.props;
    return isSubject(subject) && isPart(part)
      ? { subject, subjectId, part }
      : null;
  }

  protected validate(props: StoredLoadGroup): void {
    if (props.subject === "" || props.part === "") {
      throw new ArgumentInvalidException(
        "a load group needs a subject and a part",
      );
    }
  }
}
