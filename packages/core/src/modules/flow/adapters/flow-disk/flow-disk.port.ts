import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";

export const FLOW_DISK_PORT = Symbol("FLOW_DISK_PORT");

export const FLOW_FILE_MAX_BYTES = 64 * 1024;

export interface FlowText {
  file: string;
  text: string;
}

export interface FlowDiskPort {
  home(): string;
  files(flowsFolder: string): Promise<FlowFile[]>;
  parsed(flow: FlowText): FlowFile | null;
}
