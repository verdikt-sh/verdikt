export const PROCESS_USAGE_PORT = Symbol("PROCESS_USAGE_PORT");

export interface ProcessUsage {
  pid: number;
  cpuNs: number;
  memoryBytes: number;
}

export interface ProcessUsagePort {
  read(pids: readonly number[]): Promise<ProcessUsage[]>;
  cwd(pid: number): Promise<string | null>;
  container(pid: number): Promise<string | null>;
}
