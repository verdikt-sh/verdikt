export interface CodexShellEnvironment {
  narrows: boolean;
  path: string | null;
  includeOnly: readonly string[];
}
