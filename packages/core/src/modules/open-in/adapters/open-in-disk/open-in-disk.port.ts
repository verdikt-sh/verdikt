import type {
  InspectedPath,
  ResolvedPath,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

export const OPEN_IN_DISK_PORT = Symbol("OPEN_IN_DISK_PORT");

export const FIRST_BYTES_LENGTH = 16;

export interface OpenInDiskPort {
  resolve(path: string): Promise<ResolvedPath | null>;
  inspect(path: string): Promise<InspectedPath | null>;
  shown(path: string): string;
}
