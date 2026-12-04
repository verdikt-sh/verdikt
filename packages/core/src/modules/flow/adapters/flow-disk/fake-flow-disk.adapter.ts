import {
  type FlowDiskPort,
  NEW_FLOW_NAME,
  NEW_FLOW_TEXT,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  editedText,
  flowFileOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FlowNameTakenException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowDocumentEdit,
  FlowFile,
  FlowFileRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";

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

  public textOf(flowsFolder: string, name: string): string | null {
    return this.folders.get(flowsFolder)?.get(name) ?? null;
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

  public write(
    { folder, name }: FlowFileRef,
    edit: FlowDocumentEdit,
  ): Promise<void> {
    const files = this.folderOf(folder);
    const text = files.get(name);
    if (text === undefined) {
      return Promise.reject(new Error(`no flow ${name} in ${folder}`));
    }
    try {
      files.set(name, editedText(text, edit));
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  public rename({ folder, name }: FlowFileRef, to: string): Promise<void> {
    const files = this.folderOf(folder);
    const text = files.get(name);
    if (text === undefined) {
      return Promise.reject(new Error(`no flow ${name} in ${folder}`));
    }
    if (files.has(to)) {
      return Promise.reject(
        new FlowNameTakenException("another flow has this name", {
          metadata: { folder, name: to },
        }),
      );
    }
    files.delete(name);
    files.set(to, text);
    return Promise.resolve();
  }

  public create(flowsFolder: string): Promise<string> {
    const files = this.folderOf(flowsFolder);
    let name = NEW_FLOW_NAME;
    for (let rank = 2; files.has(name); rank += 1) {
      name = `${NEW_FLOW_NAME}-${rank}`;
    }
    files.set(name, NEW_FLOW_TEXT);
    return Promise.resolve(name);
  }

  private folderOf(flowsFolder: string): Map<string, string> {
    const files = this.folders.get(flowsFolder) ?? new Map<string, string>();
    this.folders.set(flowsFolder, files);
    return files;
  }
}
