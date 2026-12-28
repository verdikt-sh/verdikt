import {
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CommandMailbox } from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import {
  FileCommandMailboxAdapter,
  REQUEST_LIMIT_BYTES,
} from "@repo/core/modules/session/adapters/command-mailbox/file-command-mailbox.adapter";
import type { CommandArrival } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const REQUEST = "0190a3c2-7b1e-7c00-a000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-a000-000000000002";

describe("FileCommandMailboxAdapter", () => {
  let root: string;
  let port: FileCommandMailboxAdapter;
  let mailbox: CommandMailbox;
  let arrivals: CommandArrival[];
  let ends: PromiseWithResolvers<void>;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-mailbox-"));
    port = new FileCommandMailboxAdapter({ folder: join(root, "boxes") });
    arrivals = [];
    ends = Promise.withResolvers();
    mailbox = await port.open(SESSION, (arrival) => {
      arrivals.push(arrival);
      arrival.write("said");
      return ends.promise;
    });
  });

  afterEach(async () => {
    ends.resolve();
    await port.discardLeftovers();
    await rm(root, { recursive: true, force: true });
  });

  const requested = (name: string): string =>
    join(mailbox.requestsFolder, name);

  const answered = (): Promise<void> =>
    vi.waitFor(async () => {
      await expect(
        readFile(join(mailbox.answersFolder, `${REQUEST}.ndjson`), "utf8"),
      ).resolves.toBe("said\n");
    });

  const heard = (count: number): Promise<void> =>
    vi.waitFor(() => {
      expect(arrivals).toHaveLength(count);
    });

  it("keeps both folders to the user alone", async () => {
    expect((await stat(mailbox.requestsFolder)).mode & 0o777).toBe(0o700);
    expect((await stat(mailbox.answersFolder)).mode & 0o777).toBe(0o700);
  });

  it("reads nothing through a link, and nothing over the limit", async () => {
    const secret = join(root, "secret");
    await writeFile(secret, "the secret");
    await symlink(secret, requested(`${REQUEST}.json`));
    await answered();
    await writeFile(
      requested(`${SECOND}.part`),
      "x".repeat(REQUEST_LIMIT_BYTES + 1),
    );
    await rename(requested(`${SECOND}.part`), requested(`${SECOND}.json`));
    await heard(2);

    expect(arrivals.map(({ text }) => text)).toEqual(["", ""]);
    await expect(readFile(secret, "utf8")).resolves.toBe("the secret");
  });

  it("leaves a file that is no request where it is", async () => {
    await writeFile(requested("notes.txt"), "x");
    await writeFile(requested(`${REQUEST}.part`), "x");
    await writeFile(requested(`${SECOND}.json`), "{}");
    await heard(1);

    await expect(readdir(mailbox.requestsFolder)).resolves.toEqual([
      `${REQUEST}.part`,
      "notes.txt",
    ]);
  });

  it("never writes over an answer that exists", async () => {
    await writeFile(requested(`${REQUEST}.json`), "one");
    await answered();
    await writeFile(requested(`${REQUEST}.json`), "two");
    await vi.waitFor(async () => {
      await expect(readdir(mailbox.requestsFolder)).resolves.toEqual([]);
    });
    await writeFile(requested(`${SECOND}.json`), "three");
    await heard(2);

    expect(arrivals.map(({ text }) => text)).not.toContain("two");
  });

  it("tells a command when whoever ran it has left", async () => {
    await writeFile(requested(`${REQUEST}.json`), "slow");
    await answered();
    await writeFile(requested(`${REQUEST}.left`), "");

    await vi.waitFor(() => {
      expect(arrivals[0]?.signal.aborted).toBe(true);
    });
  });
});
