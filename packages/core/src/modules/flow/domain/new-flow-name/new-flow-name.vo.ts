import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

export interface NewFlowNameProps {
  name: string;
}

const NAME_MAX_LENGTH = 64;

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export class NewFlowNameVO extends ValueObject<NewFlowNameProps> {
  public isValid(): boolean {
    const { name } = this.props;
    return name.length <= NAME_MAX_LENGTH && NAME.test(name);
  }

  public file(): string {
    return `${this.props.name}.yaml`;
  }

  protected validate(): void {
    return undefined;
  }
}
