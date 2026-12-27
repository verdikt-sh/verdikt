export const ENV_FILE_PORT = Symbol("ENV_FILE_PORT");

export type EnvFileRead =
  | { state: "read"; values: ReadonlyMap<string, string> }
  | { state: "absent" }
  | { state: "unreadable" };

export interface EnvFilePort {
  read(repoRoot: string): Promise<EnvFileRead>;
}
