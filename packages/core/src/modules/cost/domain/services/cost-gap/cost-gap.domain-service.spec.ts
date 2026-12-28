import type {
  HeardSession,
  ReadConversation,
} from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import { CostGapDomainService } from "@repo/core/modules/cost/domain/services/cost-gap/cost-gap.domain-service";
import { describe, expect, it } from "vitest";

const SINCE = new Date("2026-11-24T00:00:00.000Z");

function at(time: string): Date {
  return new Date(`2026-12-24T${time}:00.000Z`);
}

function session(given: Partial<HeardSession> = {}): HeardSession {
  return {
    sessionId: "one",
    startedAt: at("08:00"),
    lastActiveAt: at("10:00"),
    lastReplyAt: at("09:00"),
    lastEndAt: at("09:00"),
    counted: false,
    countedSince: SINCE,
    gap: null,
    ...given,
  };
}

function read(given: Partial<ReadConversation> = {}): ReadConversation {
  return {
    untold: null,
    unread: null,
    readAt: null,
    lastToldAt: null,
    holds: [{ sessionId: "one", from: at("08:00"), to: null }],
    ...given,
  };
}

describe("CostGapDomainService", () => {
  const rule = new CostGapDomainService();

  it.each([
    "file-gone",
    "history-off",
    "agent-reports-nothing",
    "read-failed",
  ] as const)(
    "says a session that replied is missing from its start to its last reply when the reason is %s",
    (untold) => {
      expect(rule.gapsOf([session()], read({ untold }))).toEqual([
        {
          sessionId: "one",
          reason: untold,
          missing: "all",
          from: at("08:00"),
          to: at("09:00"),
          agentVersion: null,
        },
      ]);
    },
  );

  it("says nothing of a session that never replied, whose conversation was never written", () => {
    const silent = session({ lastReplyAt: "never" });

    expect(rule.gapsOf([silent], read({ untold: "file-gone" }))).toEqual([]);
    expect(rule.gapsOf([silent], read())).toEqual([]);
  });

  it("takes the last activity of a session whose replies are no longer known", () => {
    const unknown = session({ lastReplyAt: "unknown" });

    expect(rule.gapsOf([unknown], read({ untold: "file-gone" }))).toMatchObject(
      [{ from: at("08:00"), to: at("10:00") }],
    );
    expect(rule.gapsOf([unknown], read())).toEqual([]);
  });

  it.each(["never", "unknown"] as const)(
    "keeps a gap already open while no reply is counted, when the last reply is now %s",
    (lastReplyAt) => {
      const gap = { from: at("08:00"), to: at("09:00"), agentVersion: "3.0.0" };
      const known = session({ lastReplyAt, gap });

      expect(rule.gapsOf([known], read())).toEqual([
        { ...gap, sessionId: "one", reason: "format-unknown", missing: "all" },
      ]);
      expect(rule.gapsOf([known], read({ untold: "file-gone" }))).toMatchObject(
        [{ reason: "file-gone", from: at("08:00") }],
      );
      const counted = { ...known, counted: true };
      expect(
        rule.gapsOf([counted], read({ lastToldAt: at("08:00") })),
      ).toMatchObject([{ missing: "part", from: at("08:00") }]);
      expect(rule.gapsOf([counted], read({ lastToldAt: at("08:30") }))).toEqual(
        [],
      );
    },
  );

  it("says only the part since the last full reading is missing once the file is gone", () => {
    const counted = session({ counted: true });

    expect(
      rule.gapsOf(
        [counted],
        read({ untold: "file-gone", readAt: at("08:30") }),
      ),
    ).toMatchObject([{ missing: "part", from: at("08:30"), to: at("09:00") }]);
    expect(
      rule.gapsOf(
        [counted],
        read({ untold: "file-gone", readAt: at("09:01") }),
      ),
    ).toEqual([]);
  });

  it.each([
    { counted: false, missing: "all" },
    { counted: true, missing: "part" },
  ])(
    "keeps an open gap with its new reason once the file is gone, though the file was read after the last reply (counted: $counted)",
    ({ counted, missing }) => {
      const gap = { from: at("08:15"), to: at("08:45"), agentVersion: "3.0.0" };

      expect(
        rule.gapsOf(
          [session({ counted, gap })],
          read({ untold: "file-gone", readAt: at("09:01") }),
        ),
      ).toEqual([{ ...gap, sessionId: "one", reason: "file-gone", missing }]);
    },
  );

  it("starts the gap of a newer reply no later than the one already open", () => {
    const gap = { from: at("08:15"), to: at("08:20"), agentVersion: "3.0.0" };

    expect(
      rule.gapsOf(
        [session({ counted: true, gap })],
        read({ untold: "file-gone", readAt: at("08:30") }),
      ),
    ).toEqual([
      {
        sessionId: "one",
        reason: "file-gone",
        missing: "part",
        from: at("08:15"),
        to: at("09:00"),
        agentVersion: "3.0.0",
      },
    ]);
  });

  it("says the format is unknown when a session replied and its file told no reply", () => {
    expect(rule.gapsOf([session()], read())).toMatchObject([
      { reason: "format-unknown", missing: "all", to: at("09:00") },
    ]);
    expect(rule.gapsOf([session({ counted: true })], read())).toMatchObject([
      { reason: "format-unknown", missing: "part", to: at("09:00") },
    ]);
  });

  it("says the part since the last reply its file told is missing, once a reply ended well after it", () => {
    const resumed = session({
      counted: true,
      lastReplyAt: at("09:30"),
      lastEndAt: at("09:29"),
    });

    expect(
      rule.gapsOf([resumed], read({ lastToldAt: at("08:30") })),
    ).toMatchObject([
      {
        reason: "format-unknown",
        missing: "part",
        from: at("08:30"),
        to: at("09:30"),
      },
    ]);
  });

  it.each([
    ["the end of the reply it told", at("09:00")],
    ["no end of a reply", null],
  ])("says nothing when it heard %s", (_, lastEndAt) => {
    const working = session({
      counted: true,
      lastReplyAt: at("09:40"),
      lastEndAt,
    });

    expect(
      rule.gapsOf(
        [working],
        read({ lastToldAt: new Date(at("09:00").getTime() - 2000) }),
      ),
    ).toEqual([]);
  });

  it("gives the replies it could not read to the sessions that had the conversation then", () => {
    const sessions = [
      session({ sessionId: "two", startedAt: at("08:30"), counted: true }),
      session({ sessionId: "one", counted: true }),
      session({ sessionId: "three", startedAt: at("09:30"), counted: true }),
    ];
    const unread = {
      from: at("08:15"),
      to: at("08:45"),
      agentVersion: "3.0.0",
    };

    const holds = [
      { sessionId: "one", from: at("08:00"), to: null },
      { sessionId: "two", from: at("08:30"), to: null },
      { sessionId: "three", from: at("09:30"), to: null },
    ];

    expect(
      rule.gapsOf(sessions, read({ unread, holds, lastToldAt: at("09:00") })),
    ).toEqual([
      {
        sessionId: "one",
        reason: "format-unknown",
        missing: "part",
        from: at("08:15"),
        to: at("08:30"),
        agentVersion: "3.0.0",
      },
      {
        sessionId: "two",
        reason: "format-unknown",
        missing: "part",
        from: at("08:30"),
        to: at("08:45"),
        agentVersion: "3.0.0",
      },
    ]);
  });

  it("gives a reply it could not read to the session that took the conversation back, whichever started last", () => {
    const sessions = [
      session({ sessionId: "one", counted: true }),
      session({ sessionId: "two", startedAt: at("08:30"), counted: true }),
    ];
    const holds = [
      { sessionId: "one", from: at("08:00"), to: null },
      { sessionId: "two", from: at("08:30"), to: null },
      { sessionId: "one", from: at("08:45"), to: null },
    ];
    const unread = {
      from: at("08:45"),
      to: at("08:45"),
      agentVersion: null,
    };

    expect(
      rule.gapsOf(sessions, read({ unread, holds, lastToldAt: at("09:00") })),
    ).toMatchObject([{ sessionId: "one", from: at("08:45"), to: at("08:45") }]);
  });

  it("leaves out a reply it could not read, said once no session had the conversation any more", () => {
    const holds = [
      { sessionId: "one", from: at("08:00"), to: at("08:20") },
      { sessionId: "one", from: at("09:00"), to: null },
    ];
    const unreadAt = (time: string) =>
      rule.gapsOf(
        [session({ counted: true })],
        read({
          unread: { from: at(time), to: at(time), agentVersion: null },
          holds,
          lastToldAt: at("09:00"),
        }),
      );

    expect(unreadAt("08:30")).toEqual([]);
    expect(unreadAt("08:10")).toMatchObject([
      { from: at("08:10"), to: at("08:10") },
    ]);
    expect(unreadAt("09:10")).toMatchObject([
      { from: at("09:10"), to: at("09:10") },
    ]);
  });

  it("covers the whole session when the replies it could not read have no date", () => {
    const unread = { from: null, to: null, agentVersion: null };

    expect(
      rule.gapsOf([session({ counted: true })], read({ unread })),
    ).toMatchObject([{ missing: "part", from: at("08:00"), to: at("10:00") }]);
  });

  it("leaves out what is older than the date costs are counted since", () => {
    expect(
      rule.gapsOf(
        [session({ countedSince: at("08:30") })],
        read({ untold: "file-gone" }),
      ),
    ).toMatchObject([{ from: at("08:30"), to: at("09:00") }]);
    expect(
      rule.gapsOf(
        [session({ countedSince: at("09:30") })],
        read({ untold: "file-gone" }),
      ),
    ).toEqual([]);
  });
});
