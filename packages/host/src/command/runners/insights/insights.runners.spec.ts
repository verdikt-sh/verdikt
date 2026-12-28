import {
  bootConnected,
  type ConnectedBed,
} from "@repo/host/test/connected-commands";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FRICTION = {
  id: "friction-1",
  sentence: "The lint is slow.",
  taskTitle: null,
  repo: "acme/billing",
  memberId: "thomas",
  memberName: "Thomas Petit",
  at: new Date().toISOString(),
};
const POLICY = { keep: true, maxAgeDays: 90, maxBytes: 20_000, revision: 1 };

describe("the commands of insights and storage", () => {
  let connected: ConnectedBed;

  beforeEach(async () => {
    connected = await bootConnected();
  });

  afterEach(async () => {
    const { errors } = connected.bed;
    await connected.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("prints the frictions of a member found by name, in a repo found by its short name", async () => {
    await connected.serve({
      features: ["insights"],
      insights: { frictions: [FRICTION] },
    });
    const { bed } = connected;
    await expect(
      bed.run([
        "insights",
        "frictions",
        "--member",
        "thomas petit",
        "--repo",
        "billing",
      ]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^1 friction\.\n\n- The lint is slow\.\n {2}Thomas Petit/u,
      ),
    });
    await expect(
      bed.run(["insights", "overview", "--filters"]),
    ).resolves.toMatchObject({ out: expect.stringContaining("acme/billing") });
    await expect(
      bed.run(["insights", "frictions", "--period", "2w"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("7d, 30d, 90d, 1y"),
    });
    await expect(
      bed.run(["insights", "skills", "--caller", "robot"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("says what a new limit erases before it is set, and sets it once confirmed", async () => {
    await connected.serve({
      features: ["insights"],
      insights: {
        leaving: { bytes: 1_200, count: 3 },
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
              percent: 21,
              runningOut: false,
              policy: POLICY,
            },
          ],
        },
      },
    });
    const { bed } = connected;
    await expect(bed.run(["insights", "storage"])).resolves.toMatchObject({
      out: expect.stringMatching(/conversations\s+4\.2 kB\s+4\s+yes\s+90/u),
    });
    const keep = ["storage", "keep", "conversations", "--days", "30"];
    await expect(bed.run([...keep, "--dry-run"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "Keeps 30 days, 20.0 kB at most. It erases 3 now, 1.2 kB",
      ),
    });
    await expect(bed.run([...keep, "--yes"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Changed what is kept of conversations."),
    });
    await expect(
      bed.run(["storage", "keep", "conversations"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["storage", "keep", "conversations", "--nothing", "--dry-run"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Keeps nothing."),
    });
    await expect(
      bed.run([...keep, "--nothing", "--yes"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["storage", "keep", "photos", "--forever"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("says which organization runs out of room", async () => {
    await expect(
      connected.bed.run(["storage", "status"]),
    ).resolves.toMatchObject({ exit: 0 });
  });
});
