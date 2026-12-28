import {
  bootConnected,
  type ConnectedBed,
} from "@repo/host/test/connected-commands";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const RATE = "0190a3c2-7b1e-7c00-8000-00000000a001";
const NAME = "0190a3c2-7b1e-7c00-8000-00000000b002";
const SINCE = "2026-11-14T10:00:00.000Z";

describe("the commands of what is not sent", () => {
  let connected: ConnectedBed;

  beforeEach(async () => {
    connected = await bootConnected({ playsSync: true });
  });

  afterEach(async () => {
    const { errors } = connected.bed;
    await connected.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function failing(): Promise<void> {
    return connected.playSync({
      upload: null,
      unsent: [
        {
          id: `org:task.save:${RATE}`,
          kind: "task",
          rowId: RATE,
          title: "Limit the rate",
          reason: "server-error",
          since: SINCE,
        },
        {
          id: `org:labelName.save:${NAME}`,
          kind: "label-name",
          rowId: NAME,
          title: "client=Acme",
          reason: "overtaken",
          since: SINCE,
          retries: false,
          retryable: false,
        },
      ],
    });
  }

  it("says nothing waits when everything went", async () => {
    const { bed } = connected;

    await expect(bed.run(["sync", "unsent"])).resolves.toMatchObject({
      exit: 0,
      out: "Every change was sent, or is on its way.",
    });
    await expect(bed.run(["sync", "retry"])).resolves.toMatchObject({
      exit: 0,
      out: "Every change was sent, or is on its way.",
    });
  });

  it("lists what is not sent with its reason, and the status counts it", async () => {
    await failing();
    const { bed } = connected;

    await expect(bed.run(["sync", "unsent"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /a001\s+task\s+Limit the rate\s+server-error[\s\S]*b002\s+label-name\s+client=Acme\s+overtaken/u,
      ),
    });
    await expect(bed.run(["sync", "status"])).resolves.toMatchObject({
      out: expect.stringContaining("2 not sent. See why: verdikt sync unsent"),
    });
  });

  it("tries again one change or all of them", async () => {
    await failing();
    const { bed } = connected;

    await expect(bed.run(["sync", "retry", "a001"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Limit the rate"),
    });
    await expect(bed.run(["sync", "retry"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Northwind"),
    });
  });

  it("forgets only a change that nothing can send again", async () => {
    await failing();
    const { bed } = connected;

    await expect(
      bed.run(["sync", "dismiss", "a001", "--yes"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("can still be sent"),
    });
    await expect(
      bed.run(["sync", "dismiss", "b002", "--yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Forgot"),
    });
  });

  it("lists a document over the limit, and forgets it no more than it sends it", async () => {
    await connected.playSync({
      upload: null,
      unsent: [
        {
          id: `too-large:${RATE}:plan.md`,
          kind: "document",
          rowId: `too-large:${RATE}:plan.md`,
          title: "plan.md",
          reason: "too-large",
          since: SINCE,
          retries: false,
          retryable: false,
          tooLarge: { size: 2048, maxBytes: 1024 },
        },
      ],
    });
    const { bed } = connected;

    await expect(bed.run(["sync", "unsent"])).resolves.toMatchObject({
      out: expect.stringMatching(/document\s+plan\.md\s+too-large/u),
    });
    await expect(
      bed.run(["sync", "dismiss", "plan.md", "--yes"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Make it smaller."),
    });
    await expect(bed.run(["sync", "retry", "plan.md"])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Make it smaller."),
    });
    await expect(bed.run(["sync", "retry"])).resolves.toMatchObject({
      exit: 0,
      out: "Nothing here can be sent again. See why: verdikt sync unsent",
    });
  });

  it("says when a change has no text to keep, and when none has that name", async () => {
    await failing();
    const { bed } = connected;

    await expect(bed.run(["sync", "show", "b002"])).resolves.toMatchObject({
      exit: 0,
      out: "This change has no text to keep.",
    });
    await expect(bed.run(["sync", "show", "ffff"])).resolves.toMatchObject({
      err: expect.stringContaining('No change is named "ffff"'),
    });
  });
});
