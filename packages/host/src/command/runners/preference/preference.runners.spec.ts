import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000aa01";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000aa01";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the commands of the settings, notifications, exports and reports", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("changes a setting of each kind, and gives the command that puts it back", async () => {
    await expect(
      bed.run(["preference", "set", "effort", "max"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Set "effort" to "max"\. Undo: verdikt preference set effort \w+$/u,
      ),
    });
    await expect(
      bed.run(["preference", "set", "notificationSound", "off"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["preference", "set", "shortcuts", '{"darwin":{}}']),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["preference", "set", "lastRepo", "platform"]),
    ).resolves.toMatchObject({ exit: 0 });
    const { out } = await bed.run(["preference", "list"]);
    expect(out).toMatch(/effort\s+max/u);
    expect(out).toMatch(/notificationSound\s+off/u);
  });

  it.each([
    { word: "permission-mode", value: "ask", name: "permissionMode" },
    { word: "NotificationSound", value: "off", name: "notificationSound" },
    {
      word: "current-organization",
      value: "none",
      name: "currentOrganisation",
    },
  ])("knows $word for the setting it names", async ({ word, value, name }) => {
    await expect(
      bed.run(["preference", "set", word, value]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(`Set "${name}" to "${value}".`),
    });
  });

  it("offers no undo a setting would refuse", async () => {
    const { out } = await bed.run([
      "preference",
      "set",
      "lastRepo",
      "platform",
    ]);
    expect(out).not.toContain("Undo");
  });

  it("turns a notification off on this device, and lists it so", async () => {
    await expect(
      bed.run(["notification", "set", "reply-finished", "off"]),
    ).resolves.toMatchObject({ exit: 0 });

    const { out } = await bed.run(["notification", "list"]);

    expect(out).toMatch(/reply-finished\s+off/u);
    expect(out).toMatch(/step-ask\s+on/u);
  });

  it.each([
    [["reply-ended", "off"], "No notification is named “reply-ended”."],
    [["comment", "loud"], "Write on or off, not “loud”."],
  ])("refuses to set the notification %j", async (words, reason) => {
    await expect(
      bed.run(["notification", "set", ...words]),
    ).resolves.toMatchObject({ exit: 2, err: expect.stringContaining(reason) });
  });

  it("lists each theme once", async () => {
    const { err } = await bed.run(["preference", "theme", "mauve"]);
    const listed = /There are: (.+)\./u.exec(err)?.[1]?.split(", ") ?? [];
    expect(listed).toContain("dark");
    expect(new Set(listed).size).toBe(listed.length);
  });

  it.each([
    ["speed", "fast"],
    ["effort", "huge"],
    ["notificationSound", "loud"],
    ["shortcuts", "{"],
    ["shortcuts", '{"darwin":3}'],
  ])("refuses to set %s to %s", async (name, value) => {
    await expect(
      bed.run(["preference", "set", name, value]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("takes a theme by its name or its mode", async () => {
    await expect(
      bed.run(["preference", "theme", "dark"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(bed.run(["preference", "list"])).resolves.toMatchObject({
      out: expect.stringMatching(/theme\s+dark/u),
    });
    await expect(
      bed.run(["preference", "theme", "mauve"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("asks before an agent gives new sessions more rights than its own", async () => {
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await expect(
      bed.run(["preference", "set", "permissionMode", "full-access"], {
        actor: AGENT,
      }),
    ).resolves.toMatchObject({ exit: 3 });
    await expect(
      bed.run(["preference", "set", "permissionMode", "ask"], {
        actor: AGENT,
      }),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("exports everything, then shows it", async () => {
    const { out } = await bed.run(["export", "create"]);
    expect(out).toMatch(/^Exported to ~\/Downloads\/verdikt-export-/u);
    const name = /reveal (\S+)$/u.exec(out)?.[1] ?? "";
    await expect(bed.run(["export", "reveal", name])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(
      bed.run(["export", "reveal", "../../.ssh/id"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("gives the address of a filled report, and publishes nothing", async () => {
    await expect(
      bed.run(["report", "create", "The sidebar flickers", "--browser"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("https://github.com/"),
    });
    await expect(
      bed.run(["report", "create", " ", "--browser"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("says whether the system lets it notify", async () => {
    await expect(bed.run(["notification", "status"])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(bed.run(["notification", "test"])).resolves.toMatchObject({
      exit: expect.any(Number),
    });
  });
});
