import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GetCommentInsightsQuery } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.query";
import { GetCommentInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.query-handler";
import { GetConversationInsightsQuery } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.query";
import { GetConversationInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.query-handler";
import { GetInsightsOverviewQuery } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.query";
import { GetInsightsOverviewQueryHandler } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.query-handler";
import { GetLoadInsightsQuery } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.query";
import { GetLoadInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.query-handler";
import { GetSkillInsightsQuery } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.query";
import { GetSkillInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.query-handler";
import { GetStorageInsightsQuery } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query";
import { GetStorageInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query-handler";
import { ListInsightFiltersQuery } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.query";
import { ListInsightFiltersQueryHandler } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.query-handler";
import { ListInsightFrictionsQuery } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.query";
import { ListInsightFrictionsQueryHandler } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.query-handler";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  CONNECTED_ORGANISATION_ID,
  StubCipher,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FRICTION = {
  id: "0190a3c2-7b1e-7c00-8000-0000000000f1",
  sentence: "The lint is slow.",
  taskTitle: "Fix the login",
  repo: "billing",
  memberId: "member-alex",
  memberName: "Alex Martin",
  at: new Date().toISOString(),
};

const FRICTIONS = new ListInsightFrictionsQuery({
  orgId: CONNECTED_ORGANISATION_ID,
  period: "30d",
  repo: "billing",
  member: null,
  search: "",
});

const FILTERS = new ListInsightFiltersQuery({
  orgId: CONNECTED_ORGANISATION_ID,
});

const FIGURES = {
  orgId: CONNECTED_ORGANISATION_ID,
  period: "30d",
  repo: "billing",
  member: null,
} as const;

const CONVERSATIONS = {
  conversations: 1,
  tasks: 1,
  storedBytes: 900,
  averageBytes: 900,
  byMember: [],
  byRepo: [{ repo: "billing", conversations: 1, tasks: 1, bytes: 900 }],
};

const COMMENTS = {
  threads: 1,
  previousThreads: 0,
  comments: 2,
  open: 1,
  documents: 1,
  byMember: [],
  byDocument: [
    {
      taskId: "task-1",
      taskTitle: "Fix the login",
      path: "docs/plan.md",
      repo: "billing",
      threads: 1,
      open: 1,
      lastAt: FRICTION.at,
    },
  ],
};

const SKILLS = {
  skills: [
    {
      skill: "acme:review",
      level: "org",
      uses: 3,
      members: 2,
      byPerson: 1,
      byFlow: 2,
      byAgent: 0,
    },
    {
      skill: "deploy",
      level: "repo",
      uses: 1,
      members: 1,
      byPerson: 0,
      byFlow: 0,
      byAgent: 1,
    },
  ],
  flows: [
    { flow: "ship", steps: 3, starts: 2, members: 1, reachedLast: 1 },
    { flow: "fix", steps: null, starts: 1, members: 1, reachedLast: 0 },
  ],
};

const OVERVIEW = {
  tiles: {
    skillUses: { current: 4, previous: 2 },
    flowStarts: { current: 2, previous: 0 },
    frictions: { current: 1, previous: 1 },
    conversations: { current: 4, previous: 5 },
    comments: { current: 5, previous: 6 },
  },
  perDay: [
    { day: "2026-12-09", uses: 4 },
    { day: "2026-12-10", uses: 0 },
  ],
  topSkills: [{ skill: "acme:review", level: "org", uses: 3 }],
  latestFrictions: [FRICTION],
  stored: { bytes: 4_200, disk: null },
};

const LOAD = {
  sharing: [
    {
      memberId: "member-1",
      name: "Ada",
      state: "shares",
      lastHour: "2026-12-10T08:00:00.000Z",
    },
    { memberId: "member-2", name: null, state: "unknown", lastHour: null },
  ],
  tasks: [
    {
      taskId: "task-1",
      title: "Fix the login",
      repo: "billing",
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
    },
  ],
  repos: [
    { repo: "billing", cpuMedian: 12.5, cpuPeak: 180, memoryPeak: 2_000_000 },
  ],
  byVersion: [
    {
      version: "0.5.0",
      hours: 3,
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
    },
  ],
  byCommit: [
    {
      commit: "abc1234 feat/login",
      hours: 2,
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
      lastSeenAt: "2026-12-10T08:00:00.000Z",
    },
  ],
};

const STORAGE = {
  total: 4_200,
  disk: { total: 20_000, free: 15_000 },
  perMonth: 1_300,
  curve: [
    { day: "2026-12-09", bytes: 4_000 },
    { day: "2026-12-10", bytes: 4_200 },
  ],
  kinds: [
    {
      kind: "conversations",
      bytes: 4_200,
      count: 4,
      percent: 21,
      runningOut: false,
      canStop: true,
      policy: {
        keep: true,
        maxAgeDays: 90,
        afterArchiveDays: null,
        maxBytes: 20_000,
        whenFull: "delete",
        revision: 2,
      },
      heldBytes: null,
      pending: null,
    },
  ],
  fixedKinds: [],
  heldUntil: null,
  limit: null,
};

describe("the insights queries", () => {
  let directory: string;
  let booted: BootedServer;

  async function connect(role: "admin" | "member"): Promise<void> {
    const scriptFile = join(directory, "test-server.json");
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        features: ["insights"],
        accounts: [
          {
            email: CONNECT_INPUT.email,
            password: CONNECT_INPUT.password,
            role,
          },
        ],
        insights: {
          frictions: [FRICTION, { ...FRICTION, repo: "api" }],
          conversations: CONVERSATIONS,
          comments: COMMENTS,
          skills: SKILLS,
          overview: OVERVIEW,
          load: LOAD,
          storage: STORAGE,
        },
      }),
    );
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    await booted.service.connect(CONNECT_INPUT);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-insights-"));
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("gives an admin the frictions of the filters, and the choices to filter by", async () => {
    await connect("admin");

    await expect(
      new ListInsightFrictionsQueryHandler(booted.service).execute(FRICTIONS),
    ).resolves.toEqual({ total: 1, rows: [FRICTION] });
    await expect(
      new ListInsightFiltersQueryHandler(booted.service).execute(FILTERS),
    ).resolves.toEqual({ members: [], repos: ["api", "billing"] });
  });

  it("gives an admin the figures of the conversations and of the comments", async () => {
    await connect("admin");

    await expect(
      new GetConversationInsightsQueryHandler(booted.service).execute(
        new GetConversationInsightsQuery(FIGURES),
      ),
    ).resolves.toEqual(CONVERSATIONS);
    await expect(
      new GetCommentInsightsQueryHandler(booted.service).execute(
        new GetCommentInsightsQuery(FIGURES),
      ),
    ).resolves.toEqual(COMMENTS);
  });

  it("gives an admin who shares its load, and what it takes", async () => {
    await connect("admin");

    await expect(
      new GetLoadInsightsQueryHandler(booted.service).execute(
        new GetLoadInsightsQuery(FIGURES),
      ),
    ).resolves.toEqual(LOAD);
  });

  it("gives an admin the skills, the flows and the overview", async () => {
    await connect("admin");

    await expect(
      new GetSkillInsightsQueryHandler(booted.service).execute(
        new GetSkillInsightsQuery({ ...FIGURES, level: null, caller: null }),
      ),
    ).resolves.toEqual(SKILLS);
    await expect(
      new GetInsightsOverviewQueryHandler(booted.service).execute(
        new GetInsightsOverviewQuery(FIGURES),
      ),
    ).resolves.toEqual(OVERVIEW);
  });

  it("gives an admin what the server stores", async () => {
    await connect("admin");

    await expect(
      new GetStorageInsightsQueryHandler(booted.service).execute(
        new GetStorageInsightsQuery({
          orgId: CONNECTED_ORGANISATION_ID,
          period: "90d",
        }),
      ),
    ).resolves.toEqual(STORAGE);
  });

  it("says a member is not allowed on a server that gives them no part of their own", async () => {
    await connect("member");

    await expect(
      new ListInsightFrictionsQueryHandler(booted.service).execute(FRICTIONS),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new GetConversationInsightsQueryHandler(booted.service).execute(
        new GetConversationInsightsQuery(FIGURES),
      ),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new GetCommentInsightsQueryHandler(booted.service).execute(
        new GetCommentInsightsQuery(FIGURES),
      ),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new GetSkillInsightsQueryHandler(booted.service).execute(
        new GetSkillInsightsQuery({ ...FIGURES, level: null, caller: null }),
      ),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new GetInsightsOverviewQueryHandler(booted.service).execute(
        new GetInsightsOverviewQuery(FIGURES),
      ),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new GetStorageInsightsQueryHandler(booted.service).execute(
        new GetStorageInsightsQuery({
          orgId: CONNECTED_ORGANISATION_ID,
          period: "90d",
        }),
      ),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      new ListInsightFiltersQueryHandler(booted.service).execute(FILTERS),
    ).rejects.toThrow(ServerNotAllowedException);
  });
});
