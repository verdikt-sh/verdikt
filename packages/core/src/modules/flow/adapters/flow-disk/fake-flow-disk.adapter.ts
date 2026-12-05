import type { FlowDiskPort } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { flowFileOf } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";

export const FAKE_HOME = "/fake/home";

export interface FlowText {
  name: string;
  text: string;
}

export class FakeFlowDiskAdapter implements FlowDiskPort {
  private readonly folders = new Map<string, Map<string, string>>();

  public put(flowsFolder: string, files: readonly FlowText[]): void {
    this.folders.set(
      flowsFolder,
      new Map(files.map(({ name, text }) => [name, text])),
    );
  }

  public home(): string {
    return FAKE_HOME;
  }

  public files(flowsFolder: string): Promise<FlowFile[]> {
    const files = this.folders.get(flowsFolder) ?? new Map<string, string>();
    return Promise.resolve(
      [...files].map(([name, text]) => flowFileOf(name, text)),
    );
  }
}
