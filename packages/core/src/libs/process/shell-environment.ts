import { isAbsolute, join, resolve } from "node:path";

export const SHELL_READ_GUARDS = {
  VERDIKT_RESOLVING_ENVIRONMENT: "1",
  DISABLE_AUTO_UPDATE: "true",
  ZSH_TMUX_AUTOSTART: "false",
  ZSH_TMUX_AUTOSTARTED: "true",
};

const DROPPED_VARIABLES = new Set([
  ...Object.keys(SHELL_READ_GUARDS),
  "SHLVL",
  "PWD",
  "OLDPWD",
  "_",
  "XDG_RUNTIME_DIR",
]);
const DROPPED_PREFIXES = ["ELECTRON_", "VERDIKT_"];
const INHERITED_VARIABLES = new Set([
  "INIT_CWD",
  "NODE_ENV",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_PREFIX",
]);
const INHERITED_PREFIXES = [...DROPPED_PREFIXES, "VSCODE_", "npm_", "PNPM_"];
const AGENT_SESSION_VARIABLES = new Set([
  "CLAUDECODE",
  "CLAUDE_CODE",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_PARENT_SESSION_ID",
  "CLAUDE_CODE_BRIDGE_SESSION_ID",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_DESKTOP_APP_VERSION",
  "CLAUDE_CODE_SANDBOXED",
  "CLAUDE_EFFORT",
  "CLAUDE_PID",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_JOB_DIR",
  "AI_AGENT",
]);
const CONFIG_FOLDERS = {
  HOME: "",
  XDG_CONFIG_HOME: ".config",
  CLAUDE_CONFIG_DIR: ".claude",
};
const MAX_PATH_ENTRY_CHARS = 1024;
const SYSTEM_KNOWN_PATHS = [
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/local/bin",
  "/usr/local/sbin",
  "/nix/var/nix/profiles/default/bin",
  "/run/current-system/sw/bin",
];
const HOME_KNOWN_PATHS = [
  ".local/bin",
  "bin",
  ".claude/local",
  ".npm-global/bin",
  ".bun/bin",
  ".cargo/bin",
  ".volta/bin",
  ".local/share/mise/shims",
  ".asdf/shims",
  ".nix-profile/bin",
];

function hasControlCharacter(text: string): boolean {
  return [...text].some((character) => character.charCodeAt(0) < 32);
}

function isUsablePathEntry(
  entry: string,
  isFile: (path: string) => boolean,
): boolean {
  return (
    entry.startsWith("/") &&
    entry.length <= MAX_PATH_ENTRY_CHARS &&
    !hasControlCharacter(entry) &&
    !isFile(entry)
  );
}

export function absoluteEntries(path: string | undefined): string {
  return (path ?? "")
    .split(":")
    .filter((entry) => isAbsolute(entry))
    .join(":");
}

export function mergePaths(...lists: (string | undefined)[]): string {
  const entries = lists.flatMap((list) =>
    (list ?? "").split(":").filter((entry) => entry !== ""),
  );
  return [...new Set(entries)].join(":");
}

export function movesConfig(
  launch: Record<string, string>,
  { shell, home }: { shell: Record<string, string>; home: string },
): boolean {
  const movesFolder = Object.entries(CONFIG_FOLDERS).some(([name, usual]) => {
    const folderIn = (env: Record<string, string>) =>
      resolve(env[name] || join(home, usual));
    return folderIn({ ...launch, ...shell }) !== folderIn(launch);
  });
  return (
    movesFolder ||
    Object.entries(shell).some(
      ([name, value]) =>
        name.startsWith("GIT_CONFIG") && launch[name] !== value,
    )
  );
}

export function cleanLaunchEnvironment(
  env: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        !INHERITED_VARIABLES.has(key) &&
        !INHERITED_PREFIXES.some((prefix) => key.startsWith(prefix)),
    ),
  );
}

export function withoutAgentSession(
  env: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !AGENT_SESSION_VARIABLES.has(key)),
  );
}

export function cleanShellEnvironment(
  env: Record<string, string>,
  isFile: (path: string) => boolean,
): Record<string, string> {
  const kept = Object.entries(env).filter(
    ([key]) =>
      !DROPPED_VARIABLES.has(key) &&
      !DROPPED_PREFIXES.some((prefix) => key.startsWith(prefix)),
  );
  const cleaned = Object.fromEntries(kept);
  if (cleaned.PATH !== undefined) {
    cleaned.PATH = mergePaths(
      cleaned.PATH.split(":")
        .filter((entry) => isUsablePathEntry(entry, isFile))
        .join(":"),
    );
  }
  return cleaned;
}

export function knownPaths(home: string): string {
  return [
    ...SYSTEM_KNOWN_PATHS,
    ...HOME_KNOWN_PATHS.map((entry) => join(home, entry)),
  ].join(":");
}
