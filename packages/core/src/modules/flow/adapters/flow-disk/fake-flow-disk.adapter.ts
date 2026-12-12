import type {
  FlowDiskPort,
  FlowText,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { flowFileOf } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import type { FlowFileExtension } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";

export const FAKE_HOME = "/fake/home";

export interface FlowTextInput {
  name: string;
  text: string;
  extension?: FlowFileExtension;
}

export class FakeFlowDiskAdapter implements FlowDiskPort {
  private readonly folders = new Map<string, Map<string, FlowTextInput>>();

  public put(flowsFolder: string, files: readonly FlowTextInput[]): void {
    this.folders.set(
      flowsFolder,
      new Map(
        files.map((file) => [`${file.name}${file.extension ?? ".yaml"}`, file]),
      ),
    );
  }

  public home(): string {
    return FAKE_HOME;
  }

  public files(flowsFolder: string): Promise<FlowFile[]> {
    const files =
      this.folders.get(flowsFolder) ?? new Map<string, FlowTextInput>();
    return Promise.resolve(
      [...files].map(([file, { name, text }]) =>
        flowFileOf({ name, file }, text),
      ),
    );
  }

  public parsed({ file, text }: FlowText): FlowFile | null {
    const name = new FlowFileNameVO({ file }).flowName();
    return name === null ? null : flowFileOf({ name, file }, text);
  }
}
