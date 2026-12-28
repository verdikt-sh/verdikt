import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ServerUpdatePort } from "~/server-update/adapters/server-update/server-update.port";
import { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

export interface HostUnderTest {
  updates: ServerUpdatePort;
  succeed: () => Promise<void>;
  fail: () => Promise<void>;
  close: () => Promise<void>;
}

export function versionOf(text: string): UpdateVersionVO {
  const version = UpdateVersionVO.parse(text);
  if (version === null) {
    throw new Error(`${text} is no version`);
  }
  return version;
}

export function describeServerUpdate({
  name,
  open,
}: {
  name: string;
  open: () => Promise<HostUnderTest>;
}): void {
  describe(`a server update ${name}`, () => {
    let host: HostUnderTest;

    beforeEach(async () => {
      host = await open();
    });

    afterEach(async () => {
      await host.close();
    });

    it("has none under way at first", async () => {
      const run = await host.updates.read();

      expect(run?.state).not.toBe("updating");
    });

    it("tells the version it installs, then that it is done", async () => {
      await expect(host.updates.start(versionOf("0.9.0"))).resolves.toBeNull();

      const run = await host.updates.read();
      expect(run).toMatchObject({
        version: "0.9.0",
        state: "updating",
        failure: null,
      });
      expect(run).toHaveProperty("digest");
      expect(run?.startedAt).toBeInstanceOf(Date);

      await host.succeed();
      await expect(host.updates.read()).resolves.toMatchObject({
        version: "0.9.0",
        state: "done",
        failure: null,
      });
      expect((await host.updates.read())?.digest).toMatch(/^sha256:/u);
    });

    it("refuses a second update while one runs", async () => {
      await host.updates.start(versionOf("0.9.0"));

      await expect(host.updates.start(versionOf("0.9.1"))).resolves.toBe(
        "running",
      );
    });

    it("tells that the new version did not get ready, and takes the same one again", async () => {
      await host.updates.start(versionOf("0.9.0"));
      await host.fail();

      await expect(host.updates.read()).resolves.toMatchObject({
        version: "0.9.0",
        state: "failed",
        failure: "not-ready",
      });
      await expect(host.updates.start(versionOf("0.9.0"))).resolves.toBeNull();
    });
  });
}
