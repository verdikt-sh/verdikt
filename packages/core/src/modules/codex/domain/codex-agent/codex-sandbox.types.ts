export interface CodexOwnSandbox {
  sandboxMode: string | null;
  permissionProfile: string | null;
  writableRoots: readonly string[];
  networkAccess: boolean;
}
