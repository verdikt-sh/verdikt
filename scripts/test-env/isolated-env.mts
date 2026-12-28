import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { delimiter, join } from "node:path";

type Environment = Readonly<Record<string, string | undefined>>;

interface TestHome {
  home: string;
  bin: string;
}

interface IsolationOptions extends TestHome {
  docker?: string | null;
}

const REAL_AGENT_EXCEPTION = "VERDIKT_TEST_REAL_AGENT";
const TEST_HOME_VARIABLE = "VERDIKT_TEST_HOME";

export const FALSE_BINARY = "/usr/bin/false";
const SOCKET_OVERRIDE = "TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE";
const SOCKET_INSIDE_VM = "/var/run/docker.sock";
const RYUK_DISABLED = "TESTCONTAINERS_RYUK_DISABLED";
const GIT_IDENTITY =
  "[user]\n\tname = Verdikt Test\n\temail = test@verdikt.invalid\n";
const CLAUDE_PAST_ONBOARDING = { hasCompletedOnboarding: true, theme: "dark" };
const PASSED_NAMES = new Set([
  "PATH",
  "SHELL",
  "PWD",
  "TZ",
  "LANG",
  "LANGUAGE",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "TERM",
  "TERM_PROGRAM",
  "COLORTERM",
  "FORCE_COLOR",
  "NO_COLOR",
  "CLICOLOR",
  "CLICOLOR_FORCE",
  "DEBUG",
  "CI",
  "GITHUB_ACTIONS",
  "NODE_ENV",
  "NODE_OPTIONS",
  "NODE_TEST_CONTEXT",
  "NODE_EXTRA_CA_CERTS",
  "NODE_V8_COVERAGE",
  "VITEST",
  "TEST",
  "MODE",
  "DEV",
  "PROD",
  "SSR",
  "BASE_URL",
  "PWDEBUG",
  "E2E_PORT",
  "TURBO_HASH",
  "PNPM_HOME",
  "NPM_CONFIG_STORE_DIR",
  "pnpm_config_verify_deps_before_run",
  "COREPACK_HOME",
  "LD_LIBRARY_PATH",
  "DYLD_FALLBACK_LIBRARY_PATH",
  "LIBPATH",
  "LD_PRELOAD",
  "DYLD_INSERT_LIBRARIES",
  "__CF_USER_TEXT_ENCODING",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XAUTHORITY",
  "XDG_RUNTIME_DIR",
  "XDG_SESSION_TYPE",
  "XDG_DATA_DIRS",
  "DBUS_SESSION_BUS_ADDRESS",
  "DOCKER_HOST",
  "DOCKER_CONTEXT",
  "DOCKER_TLS_VERIFY",
  "DOCKER_CERT_PATH",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "ProgramData",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
]);
const PASSED_PREFIXES = [
  "VERDIKT_",
  "LC_",
  "ELECTRON_",
  "VITEST_",
  "VITE_",
  "PW_",
  "PLAYWRIGHT_",
  "TESTCONTAINERS_",
  "COREPACK_",
];
const CREDENTIAL_WORD =
  /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?|AUTH)(?:_|$)/i;
const LOCATION_VARIABLE = /^(?:GIT_|XDG_[A-Z]+_HOME$)/;

export function realHome(): string {
  return userInfo().homedir;
}

function isPassed(name: string): boolean {
  return (
    PASSED_NAMES.has(name) ||
    PASSED_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

function keepsVariable(name: string, realAgent: boolean): boolean {
  if (LOCATION_VARIABLE.test(name) || name === RYUK_DISABLED) return false;
  if (realAgent) return true;
  return isPassed(name) && !CREDENTIAL_WORD.test(name);
}

export function allowedTestVariables(env: Environment): Record<string, string> {
  const realAgent = env[REAL_AGENT_EXCEPTION] === "1";
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === "string" && keepsVariable(name, realAgent)) {
      kept[name] = value;
    }
  }
  return kept;
}

export function dockerHost(
  home: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  const socket = [
    join(home, ".docker/run/docker.sock"),
    join(home, ".docker/desktop/docker.sock"),
    join(home, ".colima/default/docker.sock"),
    "/var/run/docker.sock",
  ].find((candidate) => exists(candidate));
  return socket === undefined ? null : `unix://${socket}`;
}

function dockerVariables(
  kept: Record<string, string>,
  docker: string | null,
): Record<string, string> {
  const host = kept.DOCKER_HOST ?? docker;
  if (host === null) return {};
  const throughVm =
    host.includes("/.colima/") && kept[SOCKET_OVERRIDE] === undefined;
  return {
    DOCKER_HOST: host,
    ...(throughVm ? { [SOCKET_OVERRIDE]: SOCKET_INSIDE_VM } : {}),
  };
}

export function dockerTestVariables(
  env: Environment,
  docker: string | null = dockerHost(realHome()),
): Record<string, string> {
  return dockerVariables(allowedTestVariables(env), docker);
}

export function prepareTestHome(): TestHome {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-test-home-")));
  const bin = join(home, ".verdikt-test-bin");
  mkdirSync(bin);
  symlinkSync(FALSE_BINARY, join(bin, "claude"));
  symlinkSync(FALSE_BINARY, join(bin, "codex"));
  symlinkSync(FALSE_BINARY, join(bin, "grok"));
  writeFileSync(join(home, ".gitconfig"), GIT_IDENTITY);
  writeFileSync(join(home, ".zshrc"), "");
  writeFileSync(
    join(home, ".claude.json"),
    JSON.stringify(CLAUDE_PAST_ONBOARDING),
  );
  return { home, bin };
}

export function isolatedTestEnv(
  env: Environment,
  { home, bin, docker = dockerHost(realHome()) }: IsolationOptions,
): Record<string, string> {
  const kept = allowedTestVariables(env);
  const realAgent = env[REAL_AGENT_EXCEPTION] === "1";
  return {
    ...kept,
    ...dockerVariables(kept, docker),
    HOME: home,
    [TEST_HOME_VARIABLE]: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    ...(realAgent
      ? {}
      : {
          PATH: [bin, kept.PATH].filter(Boolean).join(delimiter),
          CLAUDE_CODE_EXECUTABLE: FALSE_BINARY,
        }),
  };
}
