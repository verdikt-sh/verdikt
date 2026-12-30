import type { SecretPlace } from "@repo/core/modules/flow-secret/flow-secret.service";

export interface KeptSecretResponseDto {
  space: string | null;
  common: boolean;
  name: string;
  preview: string;
  flows: string[] | null;
  tools: string[];
  setAt: Date;
  replacedAt: Date | null;
  usedAt: Date | null;
  usedBy: string[];
  usedByTools: string[];
}

export interface ShellSecretResponseDto {
  name: string;
  usedBy: string[];
}

export interface SecretsResponseDto {
  place: SecretPlace | null;
  fileOffered: boolean;
  file: string;
  unreadable: boolean;
  kept: KeptSecretResponseDto[];
  shell: ShellSecretResponseDto[];
  flows: string[];
  tools: string[];
  shortest: number;
}
