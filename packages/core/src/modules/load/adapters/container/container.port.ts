import type { LoadContainer } from "@repo/core/modules/load/domain/load.types";

export const CONTAINER_PORT = Symbol("CONTAINER_PORT");

export type ContainerView = LoadContainer;

export interface ContainerUsage {
  id: string;
  cpuNs: number;
  memoryBytes: number;
}

export type ContainerList = ContainerView[] | "unreachable";

export interface ContainerPort {
  list(): Promise<ContainerList>;
  usage(ids: readonly string[]): Promise<ContainerUsage[]>;
}
