import { createHash } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { HOST_ENV } from "@repo/host/host-protocol";
import type { SendKind, SendRule } from "@repo/server-contract/send-rule";

type ServerLoad = { cpuMedian: number; cpuPeak: number; memoryPeak: number };

type ServerDisk = { total: number; free: number };

export type TestServerScript = {
  answers: "ok" | "unreachable";
  organisation: string;
  documents: { keptKinds: string[]; maxBytes: number };
  release: string;
  protocol: number;
  appFloor: { protocol: number; release: string };
  accounts: {
    email: string;
    password: string;
    role: "owner" | "admin" | "member";
  }[];
  devices: {
    id: string;
    name: string;
    appVersion: string;
    signedInAt: string;
    lastActiveAt: string;
  }[];
  features: string[];
  serverUpdate: { way: "none" | "compose" | "cloud-run" };
  session: "valid" | "revoked";
  links: {
    token: string;
    kind: "invitation" | "first-admin" | "reset";
    state: "valid" | "used" | "expired";
    invitedBy: string | null;
    email: string | null;
  }[];
  members: {
    id: string;
    name: string;
    email: string;
    role: "owner" | "admin" | "member";
    deviceCount: number;
  }[];
  issues: { invitation: string; reset: string };
  sending: {
    rules: Partial<Record<SendKind, SendRule>>;
    full: string[];
    revision: number;
  };
  insights: {
    frictions: {
      id: string;
      sentence: string;
      taskTitle: string | null;
      repo: string;
      memberId: string;
      memberName: string | null;
      at: string;
    }[];
    conversations: {
      conversations: number;
      tasks: number;
      storedBytes: number;
      averageBytes: number;
      byMember: {
        memberId: string;
        name: string | null;
        conversations: number;
        tasks: number;
        bytes: number;
      }[];
      byRepo: {
        repo: string | null;
        conversations: number;
        tasks: number;
        bytes: number;
      }[];
    } | null;
    comments: {
      threads: number;
      previousThreads: number;
      comments: number;
      open: number;
      documents: number;
      byMember: {
        memberId: string;
        name: string | null;
        threads: number;
        comments: number;
      }[];
      byDocument: {
        taskId: string;
        taskTitle: string;
        path: string;
        repo: string;
        threads: number;
        open: number;
        lastAt: string;
      }[];
    } | null;
    skills: {
      skills: {
        skill: string;
        level: "org" | "repo";
        uses: number;
        members: number;
        byPerson: number;
        byFlow: number;
        byAgent: number;
      }[];
      flows: {
        flow: string;
        steps: number | null;
        starts: number;
        members: number;
        reachedLast: number;
      }[];
    };
    overview: {
      tiles: Record<
        "skillUses" | "flowStarts" | "frictions" | "conversations" | "comments",
        { current: number; previous: number }
      >;
      perDay: { day: string; uses: number }[];
      topSkills: { skill: string; level: "org" | "repo"; uses: number }[];
      latestFrictions: TestServerScript["insights"]["frictions"];
      stored: { bytes: number; disk: ServerDisk | null } | null;
    } | null;
    load: {
      sharing: {
        memberId: string;
        name: string | null;
        state: "shares" | "does-not-share" | "unknown";
        lastHour: string | null;
      }[];
      tasks: ({ taskId: string; title: string; repo: string } & ServerLoad)[];
      repos: ({ repo: string } & ServerLoad)[];
      byVersion: ({ version: string; hours: number } & ServerLoad)[];
      byCommit: ({
        commit: string;
        hours: number;
        lastSeenAt: string;
      } & ServerLoad)[];
    } | null;
    leaving: { bytes: number; count: number };
    storage: {
      total: number;
      disk: ServerDisk | null;
      perMonth: number | null;
      curve: { day: string; bytes: number }[];
      kinds: {
        kind: string;
        bytes: number;
        count: number;
        percent: number | null;
        runningOut: boolean;
        policy: {
          keep: boolean;
          maxAgeDays: number | null;
          maxBytes: number | null;
          revision: number;
        };
      }[];
    } | null;
    storageNumber: number | null;
    alerts: {
      subject: string;
      bytes: number;
      limit: number;
      percent: number;
      perMonth: number | null;
      fullInDays: number | null;
      since: string;
    }[];
  };
};

export const NORTHWIND: TestServerScript = {
  answers: "ok",
  organisation: "Northwind",
  documents: {
    keptKinds: ["markdown", "html", "image", "pdf"],
    maxBytes: 25 * 1024 * 1024,
  },
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
  devices: [],
  features: [],
  serverUpdate: { way: "none" },
  session: "valid",
  links: [],
  members: [],
  issues: { invitation: "k7Qm2x9RtVbA4nLp", reset: "Zp4cW8sJ1uYd6HqE" },
  sending: { rules: {}, full: [], revision: 0 },
  insights: {
    frictions: [],
    conversations: null,
    comments: null,
    skills: { skills: [], flows: [] },
    overview: null,
    load: null,
    leaving: { bytes: 0, count: 0 },
    storage: null,
    storageNumber: null,
    alerts: [],
  },
};

const ORGANISATION_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

export function scriptedIdentity(email: string): {
  orgId: string;
  owner: string;
} {
  const hex = createHash("sha256").update(email).digest("hex");
  const owner = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
  return { orgId: ORGANISATION_ID, owner };
}

export class TestServer {
  public readonly env: Record<string, string>;
  private readonly file: string;
  private writes = 0;

  public constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, "test-server.json");
    this.env = { [HOST_ENV.testServer]: this.file };
  }

  public write(script: TestServerScript): void {
    this.writes += 1;
    const temporary = `${this.file}.${String(this.writes)}.tmp`;
    writeFileSync(temporary, JSON.stringify(script));
    renameSync(temporary, this.file);
  }
}
