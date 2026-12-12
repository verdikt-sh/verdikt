export const SYSTEM_PORT = Symbol("SYSTEM_PORT");

export interface SystemProcess {
  pid: number;
  parentPid: number;
  platform: string;
  startedAt: string;
}

export interface SystemMachine {
  chip: string;
  cores: number;
  memoryBytes: number;
  os: string;
  osVersion: string;
}

export interface SystemOwner {
  home: string;
  user: string;
  deviceName: string;
  osName: string;
}

export interface SystemPort {
  describeProcess(): SystemProcess;
  describeMachine(): SystemMachine;
  describeOwner(): Promise<SystemOwner>;
  elapsedMs(): number;
}
