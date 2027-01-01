import type { StoredItem } from "@repo/core/modules/device-storage/device-storage.service";
import {
  bringsBack,
  deviceKindOf,
} from "@repo/core/test-utils/device-storage-testing";
import {
  bootBesideAServer,
  CONNECT,
  type ConnectedBed,
  MEMBER_PASSWORD,
} from "@repo/host/test/connected-commands";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN_CODE: StoredItem = {
  kind: "run-code",
  id: "copy-1",
  name: "Copy of round 2",
  bytes: 4_200,
  taskId: null,
  taskTitle: null,
  person: null,
  repository: null,
  organisationId: null,
  isPersonal: true,
  archivedAt: null,
  lastOpenedAt: null,
  writtenAt: null,
  isWaiting: false,
  isHeldOpen: false,
  where: "device",
  comesBack: "no",
};

describe("the commands of the storage of this device", () => {
  let connected: ConnectedBed;

  async function said(...argv: string[]): Promise<string> {
    const { exit, out, err } = await connected.bed.run(["storage", ...argv]);
    return `${String(exit)} ${out}${err}`;
  }

  beforeEach(async () => {
    connected = await bootBesideAServer();
    await connected.serve({
      features: ["send-rules"],
      sending: {
        rules: { conversations: "required" },
        full: ["costs"],
        revision: 1,
      },
    });
    await connected.bed.run([...CONNECT], { stdin: MEMBER_PASSWORD });
    const runCode = deviceKindOf(connected.bed.app, "run-code");
    vi.spyOn(runCode, "measure").mockResolvedValue({
      bytes: 4_200,
      count: 1,
      byScope: [],
    });
    vi.spyOn(runCode, "list").mockResolvedValue([RUN_CODE]);
  });

  afterEach(async () => {
    const { errors } = connected.bed;
    await connected.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("prints what is kept, its size and each thing", async () => {
    await vi.waitFor(async () => {
      expect(await said("list")).toMatch(
        /^0 [\d.]+ kB in all\.\n.*run-code +4\.2 kB +1 /su,
      );
    });
    expect(await said("items", "run-code")).toMatch(
      /copy-1.*Copy of round 2.*1 in all, 4\.2 kB/su,
    );
    expect(
      await said("items", "--personal", "--organization", "northwind"),
    ).toMatch(/^2 /u);
    expect(await said("items", "photos")).toMatch(/^2 .*The kinds are/su);
    expect(await said("items", "--from", "there")).toMatch(/^2 /u);
  });

  it("changes a setting by default and for one organization", async () => {
    expect(await said("set", "documentDays", "30", "--yes")).toMatch(/^0 /u);
    expect(
      await said(
        "set",
        "send-costs",
        "off",
        "--organization",
        "northwind",
        "--yes",
      ),
    ).toMatch(/^0 /u);
    await vi.waitFor(async () => {
      expect(await said("settings")).toMatch(
        /By default\n.*documentDays\s+30.*Northwind\n.*send-conversations\s+yes \(required\)/su,
      );
    });
  });

  it("says what a stricter setting removes, and changes nothing on a dry run", async () => {
    vi.spyOn(
      deviceKindOf(connected.bed.app, "run-code"),
      "list",
    ).mockResolvedValue([{ ...RUN_CODE, archivedAt: 0 }]);
    expect(await said("set", "run-code", "30", "--dry-run")).toMatch(
      /^0 Sets run-code to 30, by default\. It removes 1 item, 4\.2 kB, not before \d{4}-\d{2}-\d{2}\. Until then: verdikt storage cancel\. Nothing was done\./u,
    );
    expect(await said("settings")).toMatch(/run-code\s+forever/u);
    expect(await said("set", "documentDays", "30", "--dry-run")).toMatch(
      /It removes nothing now\. Nothing was done\./u,
    );
    expect(await said("set", "conversations", "7", "--dry-run")).toMatch(
      /by default\. What moves leaves this device only once the server holds all of it\. Nothing was done\./u,
    );
    expect(await said("set", "onArchive", "0", "--dry-run")).toMatch(
      /by default\. Nothing was done\./u,
    );
    await vi.waitFor(async () => {
      expect(await said("set", "maxBytes", "1kb", "--dry-run")).toMatch(
        /^0 Sets maxBytes to 1kb, for the whole device\. Verdikt uses [\d.]+ kB: the next clean-up removes what can come back\. Nothing was done\./u,
      );
    });
    expect(await said("set", "send-costs", "off", "--dry-run")).toMatch(
      /^0 Sets send-costs to off, by default\. Nothing was done\./u,
    );
  });

  it("prints what the members send, and changes a rule", async () => {
    await vi.waitFor(async () => {
      expect(await said("sends")).toMatch(/costs\s+required\s+yes/u);
    });
    expect(await said("sends", "--members")).toMatch(/^0 /u);
    expect(await said("require", "conversations", "sometimes")).toMatch(
      /^2 .*required, choice, never/su,
    );
    expect(await said("require", "conversations", "never", "--yes")).toMatch(
      /^0 /u,
    );
    expect(await said("sends")).toMatch(/conversations\s+never/u);
  });

  it("prints the policies of the server to a member, without a size", async () => {
    await connected.serve({
      features: ["insights", "storage-policies"],
      insights: {
        storage: {
          total: 4_200,
          disk: null,
          perMonth: null,
          curve: [],
          kinds: [
            {
              kind: "conversations",
              bytes: 4_200,
              count: 4,
              percent: null,
              runningOut: false,
              policy: {
                keep: true,
                maxAgeDays: 90,
                afterArchiveDays: null,
                maxBytes: null,
                whenFull: "stop",
                revision: 1,
              },
              heldBytes: 0,
            },
          ],
          fixedKinds: [],
          limit: {
            maxBytes: null,
            percent: null,
            runningOut: false,
            revision: 0,
          },
        },
      },
    });

    await vi.waitFor(async () => {
      expect(await said("policies")).toMatch(
        /^0 .*conversations\s+90 days\s+stop.*All kinds together: no limit/su,
      );
    });
    expect(await said("policies")).not.toContain("4.2 kB");
  });

  it("says nothing waits or moves while nothing does", async () => {
    expect(await said("pending")).toBe("0 No removal waits.");
    expect(await said("moves")).toBe("0 Nothing moves to a server.");
  });

  it.each([
    ["cancel", "7f3a"],
    ["remove", "costs", "costs"],
    ["bring-back", "conversations", "7f3a"],
  ])("never says %s was done while Verdikt cannot do it", async (...argv) => {
    expect(await said(...argv, "--yes")).toMatch(/^[1-9]/u);
  });

  it("names what the server no longer has of what it brought back", async () => {
    bringsBack(connected.bed.app, {
      bytes: 10,
      count: 1,
      missing: ["tool-results/call-1.txt"],
      stayed: [],
    });

    expect(await said("bring-back", "conversations", "7f3a", "--yes")).toBe(
      "0 1 brought back, 10 B.\n\nIts server no longer has: tool-results/call-1.txt.",
    );
  });

  it("says what came back, and why each of the rest did not", async () => {
    bringsBack(connected.bed.app, {
      bytes: 10,
      count: 1,
      missing: [],
      stayed: [
        { ref: { kind: "conversations", id: "8c1d" }, reason: "open" },
        { ref: { kind: "conversations", id: "9e2f" }, reason: "unreachable" },
      ],
    });

    const answer = await said(
      "bring-back",
      "conversations",
      "7f3a",
      "8c1d",
      "9e2f",
      "--yes",
    );

    expect(answer).toMatch(/^1 1 brought back, 10 B\./u);
    expect(answer).toMatch(/8c1d\s+it is in use on this device/u);
    expect(answer).toMatch(/9e2f\s+its server cannot be reached/u);
  });

  it("frees nothing where nothing is cached", async () => {
    expect(await said("free", "caches", "--yes")).toBe('0 Freed up "caches".');
    expect(await said("clear", "--yes")).toBe("0 Emptied the caches.");
  });

  it("refuses a group it does not know", async () => {
    expect(await said("free", "photos")).toMatch(/^2 .*The groups are/su);
  });
});
