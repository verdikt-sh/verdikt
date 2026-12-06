import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import {
  FLOW_FILE_EXTENSIONS,
  type FlowFileExtension,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";

export interface FlowFileNameProps {
  file: string;
}

export class FlowFileNameVO extends ValueObject<FlowFileNameProps> {
  public extension(): FlowFileExtension | null {
    const { file } = this.props;
    const extension = FLOW_FILE_EXTENSIONS.find((candidate) =>
      file.endsWith(candidate),
    );
    return extension === undefined || file.length === extension.length
      ? null
      : extension;
  }

  public flowName(): string | null {
    const extension = this.extension();
    return extension === null
      ? null
      : this.props.file.slice(0, -extension.length);
  }

  protected validate(): void {
    return undefined;
  }
}
