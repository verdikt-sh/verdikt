import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

const SCRIPT = join(import.meta.dirname, "deploy.sh");
const REPOSITORY =
  "europe-west1-docker.pkg.dev/a-project/ghcr/verdikt-sh/verdikt-server";
const NO_BINDING =
  "ERROR: (gcloud) Policy binding with the specified principal and role not found!";

const FAKE_GCLOUD = `#!/bin/bash
printf '%s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  *"run services list"*)
    [ -z "$LIST_ERROR" ] || { echo "$LIST_ERROR" >&2; exit 1; }
    [ -z "$SERVICE_JSON" ] || echo verdikt-server ;;
  *"run services describe"*) printf '%s\\n' "$SERVICE_JSON" ;;
  *"iam roles describe"*) [ "$HAS_ROLE" = yes ] || exit 1 ;;
  *remove-iam-policy-binding*)
    [ -z "$REMOVE_ERROR" ] || { echo "$REMOVE_ERROR" >&2; exit 1; } ;;
  *"secrets versions access"*) echo a-secret ;;
esac
`;

function serviceJson(
  image: string,
  annotations: Record<string, string> = {},
): string {
  return JSON.stringify(
    {
      metadata: { name: "verdikt-server" },
      spec: {
        template: {
          metadata: { annotations },
          spec: { containers: [{ image }] },
        },
      },
    },
    null,
    2,
  );
}

describe("deploy.sh", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "vk-deploy-"));
    writeFileSync(join(directory, "gcloud"), FAKE_GCLOUD);
    chmodSync(join(directory, "gcloud"), 0o755);
    writeFileSync(join(directory, "log"), "");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function deploy(settings: Record<string, string> = {}) {
    const { status, stdout, stderr } = spawnSync("/bin/bash", [SCRIPT], {
      encoding: "utf8",
      env: {
        PATH: `${directory}:/usr/bin:/bin`,
        FAKE_LOG: join(directory, "log"),
        PROJECT: "a-project",
        DOMAIN: "verdikt.example.com",
        ORG_NAME: "Example",
        ...settings,
      },
    });
    const calls = readFileSync(join(directory, "log"), "utf8").split("\n");
    return { status, stdout, stderr, calls };
  }

  test("deploys 0.8.0 only when the service does not exist, and says so", () => {
    const { status, stdout } = deploy();

    assert.equal(status, 0);
    assert.match(stdout, /^==> Version to deploy: 0\.8\.0$/m);
    assert.match(stdout, /verdikt-server:0\.8\.0$/m);
  });

  test("keeps the version the service runs, named by its tag", () => {
    const { stdout } = deploy({
      SERVICE_JSON: serviceJson(`${REPOSITORY}:0.10.2`),
    });

    assert.match(stdout, /^==> Version to deploy: 0\.10\.2$/m);
  });

  test("keeps the version an update from the app installed by digest", () => {
    const { stdout } = deploy({
      SERVICE_JSON: serviceJson(`${REPOSITORY}@sha256:${"a".repeat(64)}`, {
        "verdikt.sh/version": "0.11.0",
      }),
    });

    assert.match(stdout, /^==> Version to deploy: 0\.11\.0$/m);
  });

  for (const image of [
    `${REPOSITORY}:0.9.0-beta.1`,
    `${REPOSITORY}@sha256:${"a".repeat(64)}`,
    `${REPOSITORY}:latest`,
  ]) {
    test(`stops rather than guess the version of ${image}`, () => {
      const { status, stderr, calls } = deploy({
        SERVICE_JSON: serviceJson(image),
      });

      assert.notEqual(status, 0);
      assert.match(stderr, /Set VERSION/);
      assert.ok(!calls.some((call) => call.includes("services replace")));
    });
  }

  test("stops when it cannot tell whether the service exists", () => {
    const { status, stderr, calls } = deploy({
      LIST_ERROR: "ERROR: the network is down",
    });

    assert.notEqual(status, 0);
    assert.match(stderr, /the network is down/);
    assert.ok(!calls.some((call) => call.includes("services replace")));
  });

  test("refuses a VERSION that is no plain release, before it calls anything", () => {
    for (const VERSION of ["latest", "0.9", "0.9.0-beta.1", "x0.9.0"]) {
      const { status, stderr, calls } = deploy({ VERSION });

      assert.equal(status, 2);
      assert.match(stderr, /VERSION/);
      assert.deepEqual(calls, [""]);
    }
  });

  test("takes the rights back, and accepts that they were never given", () => {
    const { status, calls } = deploy({ REMOVE_ERROR: NO_BINDING });

    assert.equal(status, 0);
    assert.equal(
      calls.filter((call) => call.includes("remove-iam-policy-binding")).length,
      3,
    );
  });

  test("fails when a right could not be taken back", () => {
    const { status, stderr } = deploy({
      REMOVE_ERROR: "ERROR: PERMISSION_DENIED",
    });

    assert.notEqual(status, 0);
    assert.match(stderr, /PERMISSION_DENIED/);
    assert.match(stderr, /could not be taken back/);
  });

  test("creates the role of the updates, or brings an existing one back to its two rights", () => {
    const permissions = "--permissions=run.services.get,run.services.update";
    const roleCalls = (HAS_ROLE: string) =>
      deploy({ SELF_UPDATE: "on", HAS_ROLE }).calls.filter((call) =>
        call.includes(permissions),
      );

    assert.match(roleCalls("no").join("\n"), /iam roles create/);
    writeFileSync(join(directory, "log"), "");
    assert.match(roleCalls("yes").join("\n"), /iam roles update/);
  });
});
