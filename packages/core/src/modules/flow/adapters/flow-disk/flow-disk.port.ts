import type {
  FlowDocumentEdit,
  FlowFile,
  FlowFileRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export const FLOW_DISK_PORT = Symbol("FLOW_DISK_PORT");

export const FLOW_FILE_MAX_BYTES = 64 * 1024;

export const NEW_FLOW_NAME = "new-flow";

export const NEW_FLOW_TEXT = "steps:\n";

export interface FlowDiskPort {
  home(): string;
  files(flowsFolder: string): Promise<FlowFile[]>;
  write(file: FlowFileRef, edit: FlowDocumentEdit): Promise<void>;
  rename(file: FlowFileRef, name: string): Promise<void>;
  create(flowsFolder: string): Promise<string>;
}
