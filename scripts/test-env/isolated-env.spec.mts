import assert from "node:assert/strict";
import { readFileSync, readlinkSync, rmSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  dockerHost,
  dockerTestVariables,
  isolatedTestEnv,
  prepareTestHome,
  allowedTestVariables,
} from "./isolated-env.mts";

test("keeps only the variables a test run needs, as turbo's strict mode does", () => {
  assert.deepEqual(
    allowedTestVariables({
      PATH: "/bin",
      LANG: "C",
      LC_ALL: "C",
      TMPDIR: "/tmp/x",
      CI: "true",
      DISPLAY: ":99",
      XAUTHORITY: "/tmp/xauth",
      ELECTRON_ENABLE_LOGGING: "1",
      VERDIKT_TEST_DATABASE: "postgres",
      VITEST_POOL_ID: "1",
      NODE_TEST_CONTEXT: "child-v8",
      E2E_PORT: "4173",
    }),
    {
      PATH: "/bin",
      LANG: "C",
      LC_ALL: "C",
      TMPDIR: "/tmp/x",
      CI: "true",
      DISPLAY: ":99",
      XAUTHORITY: "/tmp/xauth",
      ELECTRON_ENABLE_LOGGING: "1",
      VERDIKT_TEST_DATABASE: "postgres",
      VITEST_POOL_ID: "1",
      NODE_TEST_CONTEXT: "child-v8",
      E2E_PORT: "4173",
    },
  );
});

test("drops a secret whatever its name, and every variable it does not know", () => {
  assert.deepEqual(
    allowedTestVariables({
      PATH: "/bin",
      AWS_SECRET_ACCESS_KEY: "x",
      KUBECONFIG: "/me/.kube/config",
      "NPM_CONFIG_//registry.npmjs.org/:_authToken": "x",
      npm_config__authToken: "x",
      NODE_AUTH_TOKEN: "x",
      TURBO_TOKEN: "x",
      VERCEL_TOKEN: "x",
      DOCKER_AUTH_CONFIG: "x",
      DOCKER_CONFIG: "/me/.docker",
      VERDIKT_RELAY_TOKEN: "x",
      ELECTRON_SIGNING_PASSWORD: "x",
      HTTPS_PROXY: "http://user:pass@proxy",
      ACME_CREDENTIALS: "x",
      GIT_DIR: "x",
      XDG_CONFIG_HOME: "x",
      CLAUDECODE: "1",
      CLAUDE_CODE_OAUTH_TOKEN: "x",
      ANTHROPIC_API_KEY: "x",
      GH_TOKEN: "x",
      SSH_AUTH_SOCK: "x",
    }),
    { PATH: "/bin" },
  );
});

test("moves the home and puts a claude that fails first in the PATH", () => {
  const env = isolatedTestEnv(
    { PATH: "/bin", HOME: "/real", GIT_DIR: "x" },
    { home: "/fake", bin: "/fake/bin", docker: null },
  );

  assert.equal(env.HOME, "/fake");
  assert.equal(env.PATH, "/fake/bin:/bin");
  assert.equal(env.CLAUDE_CODE_EXECUTABLE, "/usr/bin/false");
  assert.equal(env.GIT_DIR, undefined);
  assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
});

test("the throwaway home puts agents that fail first", () => {
  const { home, bin } = prepareTestHome();
  try {
    assert.equal(readlinkSync(join(bin, "claude")), "/usr/bin/false");
    assert.equal(readlinkSync(join(bin, "codex")), "/usr/bin/false");
    assert.equal(readlinkSync(join(bin, "grok")), "/usr/bin/false");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the throwaway home has a claude past its first-run onboarding", () => {
  const { home } = prepareTestHome();
  try {
    assert.deepEqual(
      JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")),
      { hasCompletedOnboarding: true, theme: "dark" },
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the named exception keeps a real agent reachable, never the git locations", () => {
  const env = isolatedTestEnv(
    {
      VERDIKT_TEST_REAL_AGENT: "1",
      PATH: "/bin",
      ANTHROPIC_API_KEY: "kept",
      ACME_CREDENTIALS: "kept",
      GIT_DIR: "x",
    },
    { home: "/fake", bin: "/fake/bin", docker: null },
  );

  assert.equal(env.PATH, "/bin");
  assert.equal(env.ANTHROPIC_API_KEY, "kept");
  assert.equal(env.ACME_CREDENTIALS, "kept");
  assert.equal(env.CLAUDE_CODE_EXECUTABLE, undefined);
  assert.equal(env.HOME, "/fake");
  assert.equal(env.GIT_DIR, undefined);
});

test("finds the Docker socket from the real home, and keeps a DOCKER_HOST already set", () => {
  assert.equal(
    dockerHost("/me", (path) => path === "/me/.docker/run/docker.sock"),
    "unix:///me/.docker/run/docker.sock",
  );
  assert.equal(
    dockerHost("/me", () => false),
    null,
  );
  assert.equal(
    isolatedTestEnv(
      { DOCKER_HOST: "tcp://kept" },
      { home: "/fake", bin: "/b", docker: "unix:///other" },
    ).DOCKER_HOST,
    "tcp://kept",
  );
});

test("reaches Colima's socket, and mounts the socket of its VM into containers", () => {
  assert.equal(
    dockerHost("/me", (path) => path === "/me/.colima/default/docker.sock"),
    "unix:///me/.colima/default/docker.sock",
  );
  const env = isolatedTestEnv(
    {},
    {
      home: "/fake",
      bin: "/b",
      docker: "unix:///me/.colima/default/docker.sock",
    },
  );
  assert.equal(env.DOCKER_HOST, "unix:///me/.colima/default/docker.sock");
  assert.equal(
    env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE,
    "/var/run/docker.sock",
  );
  assert.equal(
    isolatedTestEnv(
      { TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE: "/kept.sock" },
      {
        home: "/fake",
        bin: "/b",
        docker: "unix:///me/.colima/default/docker.sock",
      },
    ).TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE,
    "/kept.sock",
  );
  assert.equal(
    isolatedTestEnv(
      {},
      {
        home: "/fake",
        bin: "/b",
        docker: "unix:///me/.docker/run/docker.sock",
      },
    ).TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE,
    undefined,
  );
});

test("keeps Ryuk on, so a container outlives no test run", () => {
  assert.deepEqual(
    allowedTestVariables({
      TESTCONTAINERS_RYUK_DISABLED: "true",
      TESTCONTAINERS_HOST_OVERRIDE: "localhost",
    }),
    { TESTCONTAINERS_HOST_OVERRIDE: "localhost" },
  );
  assert.deepEqual(
    allowedTestVariables({
      VERDIKT_TEST_REAL_AGENT: "1",
      TESTCONTAINERS_RYUK_DISABLED: "true",
    }),
    { VERDIKT_TEST_REAL_AGENT: "1" },
  );
});

test("gives a process without Docker variables the ones that reach the socket", () => {
  assert.deepEqual(
    dockerTestVariables(
      { PATH: "/bin" },
      "unix:///me/.colima/default/docker.sock",
    ),
    {
      DOCKER_HOST: "unix:///me/.colima/default/docker.sock",
      TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE: "/var/run/docker.sock",
    },
  );
  assert.deepEqual(
    dockerTestVariables({ DOCKER_HOST: "tcp://kept" }, "unix:///other"),
    { DOCKER_HOST: "tcp://kept" },
  );
  assert.deepEqual(dockerTestVariables({}, null), {});
});

test("this very run is isolated: node --import reached it", () => {
  assert.notEqual(homedir(), userInfo().homedir);
  assert.equal(process.env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(process.env.CLAUDE_CODE_EXECUTABLE, "/usr/bin/false");
});
