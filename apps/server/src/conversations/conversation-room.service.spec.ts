import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  FreedRoom,
  RoomToFree,
} from "~/conversations/conversation-pruning.service";
import type { PolicyInForce } from "~/storage/storage.service";

import { ConversationRoomService } from "./conversation-room.service";

const LIMIT = 10_000;
const MARGIN = 100;

let stored: number;
let asked: RoomToFree[];
let warnings: string[];
let logged: unknown[];
let release: (() => void)[];
let isSlow: boolean;

async function freeRoom(room: RoomToFree): Promise<FreedRoom> {
  asked.push(room);
  if (isSlow) {
    await new Promise<void>((resolve) => {
      release.push(resolve);
    });
  }
  const freed = Math.min(stored - room.downTo, room.budget ?? Infinity);
  stored -= freed;
  return { bytes: freed, count: 1, failures: [] };
}

const pruning = {
  countBytes: () => Promise.resolve(stored),
  freeRoom: vi.fn(freeRoom),
};

function service(): ConversationRoomService {
  return new ConversationRoomService(pruning, {
    info: (message, fields) => {
      logged.push({ message, ...fields });
    },
    warn: (message) => {
      warnings.push(message);
    },
  });
}

let room: ConversationRoomService;

function arriving(
  storedSize: number,
  policy: Partial<PolicyInForce> = {},
): Promise<void> {
  stored += storedSize;
  return room.makeRoom({
    copyId: "receiving",
    storedSize,
    policy: {
      keep: true,
      maxBytes: LIMIT,
      confirmed: true,
      grant: null,
      ...policy,
    },
  });
}

async function isSettled(work: Promise<void>): Promise<boolean> {
  let isDone = false;
  void work.then(() => {
    isDone = true;
  });
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  return isDone;
}

beforeEach(() => {
  vi.clearAllMocks();
  stored = LIMIT;
  asked = [];
  warnings = [];
  logged = [];
  release = [];
  isSlow = false;
  room = service();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ConversationRoomService", () => {
  it("frees nothing without a limit, or up to it", async () => {
    await arriving(50, { maxBytes: null });
    stored = LIMIT - 50;
    await arriving(50);

    expect(asked).toEqual([]);
  });

  it("goes 1% below a confirmed limit, so the next uploads free nothing", async () => {
    await arriving(MARGIN + 1);
    expect(stored).toBe(LIMIT - MARGIN);
    expect(asked).toEqual([
      {
        downTo: LIMIT - MARGIN,
        newestCopyId: "receiving",
        budget: null,
        grant: null,
        signal: expect.any(AbortSignal) as AbortSignal,
      },
    ]);

    await arriving(50);
    await arriving(50);
    expect(asked).toHaveLength(1);
  });

  it("lets an upload go before the room is made, up to 1% past the limit", async () => {
    isSlow = true;
    const near = arriving(MARGIN);
    await expect(isSettled(near)).resolves.toBe(true);

    const past = arriving(1);
    await expect(isSettled(past)).resolves.toBe(false);

    release.shift()?.();
    await past;
    expect(asked).toHaveLength(1);
    expect(stored).toBe(LIMIT - MARGIN);
  });

  it("frees the room of ten uploads at once in one go", async () => {
    await Promise.all(Array.from({ length: 10 }, () => arriving(MARGIN)));

    expect(asked).toHaveLength(1);
    expect(stored).toBe(LIMIT - MARGIN);
  });

  it("frees again when what arrived meanwhile still passes the limit too far", async () => {
    const gate = Promise.withResolvers<FreedRoom>();
    pruning.freeRoom.mockReturnValueOnce(gate.promise);
    const first = arriving(MARGIN + 1);
    const second = arriving(MARGIN);
    await isSettled(second);
    gate.resolve({ bytes: 0, count: 1, failures: [] });

    await Promise.all([first, second]);
    expect(pruning.freeRoom).toHaveBeenCalledTimes(2);
    expect(stored).toBe(LIMIT - MARGIN);
  });

  it("frees, under a limit nobody confirmed, only what arrived, once it is 1% of the limit", async () => {
    stored = 5 * LIMIT;
    const policy = { confirmed: false };
    await arriving(MARGIN, policy);
    expect(asked).toEqual([]);

    await arriving(2 * MARGIN, policy);
    expect(asked).toMatchObject([{ downTo: LIMIT, budget: 3 * MARGIN }]);
    expect(stored).toBe(5 * LIMIT);

    await arriving(MARGIN, policy);
    expect(asked).toHaveLength(1);
  });

  it("takes from what arrives next what it freed too much, under a limit nobody confirmed", async () => {
    stored = 5 * LIMIT;
    pruning.freeRoom.mockResolvedValueOnce({
      bytes: 10 * MARGIN,
      count: 1,
      failures: [],
    });
    const policy = { confirmed: false };

    await arriving(3 * MARGIN, policy);
    await arriving(8 * MARGIN, policy);

    expect(pruning.freeRoom).toHaveBeenCalledOnce();
  });

  it("lets the upload go when the room could not be made, and tries again with the next", async () => {
    pruning.freeRoom.mockResolvedValueOnce({
      bytes: 0,
      count: 0,
      failures: [new Error("busy")],
    });

    await expect(arriving(MARGIN + 1)).resolves.toBeUndefined();
    expect(warnings).toEqual(["the oldest conversations could not be pruned"]);
    expect(logged).toEqual([]);

    await arriving(1);
    expect(stored).toBe(LIMIT - MARGIN);
    expect(logged).toEqual([
      {
        message: "the storage of a kind was pruned",
        kind: "conversations",
        rows: 1,
        bytes: 2 * MARGIN + 2,
      },
    ]);
  });

  it("ends the room under way before the server stops", async () => {
    isSlow = true;
    await arriving(1);
    await vi.waitFor(() => {
      expect(release).toHaveLength(1);
    });
    const stopping = room.beforeApplicationShutdown();
    await expect(isSettled(stopping)).resolves.toBe(false);

    release.shift()?.();
    await stopping;
    expect(stored).toBe(LIMIT - MARGIN);
  });

  it("removes before the server stops what arrived under a limit nobody confirmed", async () => {
    stored = 5 * LIMIT;
    await arriving(MARGIN, { confirmed: false });
    expect(asked).toEqual([]);

    await room.beforeApplicationShutdown();
    expect(stored).toBe(5 * LIMIT);
  });

  it("still owes what it could not free, under a limit nobody confirmed", async () => {
    stored = 5 * LIMIT;
    const policy = { confirmed: false };
    pruning.freeRoom.mockResolvedValueOnce({
      bytes: MARGIN,
      count: 1,
      failures: [new Error("busy")],
    });

    await arriving(3 * MARGIN, policy);
    await arriving(1, policy);

    expect(asked).toMatchObject([{ budget: 2 * MARGIN + 1 }]);
  });

  it("lets an upload go after two seconds while a long removal goes on, and starts no other", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSlow = true;
    const [first, second] = [arriving(LIMIT / 2), arriving(1)];

    await vi.advanceTimersByTimeAsync(1_999);
    await expect(isSettled(first)).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([first, second]);

    expect(asked).toHaveLength(1);
    expect(stored).toBeGreaterThan(LIMIT);
    release.shift()?.();
    await vi.waitFor(() => {
      expect(stored).toBe(LIMIT - MARGIN);
    });
  });

  describe("when more arrives than a removal deletes", () => {
    const GIB = 1_024 ** 3;
    const policy = {
      keep: true,
      maxBytes: 10 * GIB,
      confirmed: true,
      grant: null,
    };
    const next = { copyId: "receiving", storedSize: 1, policy };

    beforeEach(() => {
      pruning.freeRoom.mockResolvedValue({ bytes: 0, count: 1, failures: [] });
      stored = 15 * GIB;
    });

    afterEach(() => {
      pruning.freeRoom.mockReset();
      pruning.freeRoom.mockImplementation(freeRoom);
    });

    it("takes what passes a limit just lowered, and stops 5% above the least it held", async () => {
      await arriving(0, policy);
      await expect(room.takes(next)).resolves.toBe(true);

      await arriving(0.5 * GIB, policy);
      await expect(room.takes(next)).resolves.toBe(true);

      await arriving(1, policy);
      await expect(room.takes(next)).resolves.toBe(false);
    });

    it("takes again once the removal caught up, and holds what follows to the lower total", async () => {
      await arriving(0, policy);
      await arriving(0.6 * GIB, policy);
      pruning.freeRoom.mockClear();
      await expect(room.takes(next)).resolves.toBe(false);
      expect(pruning.freeRoom).toHaveBeenCalledOnce();

      stored = 12 * GIB;
      await expect(room.takes(next)).resolves.toBe(true);
      await arriving(0.6 * GIB, policy);
      await expect(room.takes(next)).resolves.toBe(false);
    });

    it("takes what arrives once the limit is raised or gone", async () => {
      await arriving(0, policy);
      await arriving(0.6 * GIB, policy);

      const unlimited = { ...policy, maxBytes: null };
      await expect(room.takes({ ...next, policy: unlimited })).resolves.toBe(
        true,
      );
      const raised = { ...policy, maxBytes: 20 * GIB };
      await expect(room.takes({ ...next, policy: raised })).resolves.toBe(true);
    });
  });
});
