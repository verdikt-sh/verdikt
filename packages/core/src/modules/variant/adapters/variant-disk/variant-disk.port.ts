import type { HostPlatform } from "@repo/core/modules/config/config.config";

export const VARIANT_DISK_PORT = Symbol("VARIANT_DISK_PORT");

export interface VariantCopyInput {
  from: string;
  to: string;
}

export interface VariantCloneInput extends VariantCopyInput {
  platform: HostPlatform;
}

export interface VariantWriteInput {
  path: string;
  bytes: Uint8Array;
}

export interface VariantFileStat {
  bytes: number;
  at: string;
}

export interface VariantDiskPort {
  exists(path: string): Promise<boolean>;
  createFolder(path: string): Promise<boolean>;
  replace(input: VariantCopyInput): Promise<boolean>;
  copyFile(input: VariantCopyInput): Promise<boolean>;
  clone(input: VariantCloneInput): Promise<boolean>;
  write(input: VariantWriteInput): Promise<boolean>;
  files(folder: string, except?: readonly string[]): Promise<string[]>;
  folders(folder: string): Promise<string[]>;
  bytesOf(path: string): Promise<Uint8Array | null>;
  statOf(path: string): Promise<VariantFileStat | null>;
  sameFile(input: VariantCopyInput): Promise<boolean>;
  remove(path: string): Promise<boolean>;
  ignoreAll(folder: string): Promise<boolean>;
}
