import {
  type Denied,
  FORBIDDEN,
  type Unidentified,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ForbiddenRefusal,
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFilters,
  InsightsFrictions,
  InsightsFrictionsFilters,
  InsightsLoad,
  InsightsOverview,
  InsightsPeriod,
  InsightsSkills,
  InsightsSkillsFilters,
  InsightsStorage,
  ServerAnswer,
  ServerInsightsPort,
  SessionKey,
  SetStoragePolicyRefusal,
  StoragePolicyChange,
  StoragePolicyLimits,
  StoragePolicyPreview,
  StoragePolicySet,
  StorageStatus,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { INSIGHTS_MINE_FEATURE } from "@repo/server-contract/protocol";

const DAY_MS = 86_400_000;

const PERIOD_DAYS: Record<InsightsPeriod, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};

const NO_CONVERSATIONS: InsightsConversations = {
  conversations: 0,
  tasks: 0,
  storedBytes: 0,
  averageBytes: 0,
  byMember: [],
  byRepo: [],
};

const NO_COMMENTS: InsightsComments = {
  threads: 0,
  previousThreads: 0,
  comments: 0,
  open: 0,
  documents: 0,
  byMember: [],
  byDocument: [],
};

const NONE = { current: 0, previous: 0 };

const NO_OVERVIEW: InsightsOverview = {
  tiles: {
    skillUses: NONE,
    flowStarts: NONE,
    frictions: NONE,
    conversations: NONE,
    comments: NONE,
  },
  perDay: [],
  topSkills: [],
  latestFrictions: [],
  stored: null,
};

const NO_LOAD: InsightsLoad = {
  sharing: [],
  tasks: [],
  repos: [],
  byVersion: [],
  byCommit: [],
};

const NO_STORAGE: InsightsStorage = {
  total: 0,
  disk: null,
  perMonth: null,
  curve: [],
  kinds: [],
};

const CALLS = {
  person: "byPerson",
  flow: "byFlow",
  agent: "byAgent",
} as const;

type SetPolicy = InsightsStorage["kinds"][number]["policy"];

interface Reader extends Granted {
  own: string | null;
}

interface NamedFigures {
  members: readonly { memberId: string }[];
  repos: readonly { repo: string | null }[];
}

function holds(
  { members, repos }: NamedFigures,
  { member, repo }: InsightsFilters,
): boolean {
  return (
    (member === null || members.some(({ memberId }) => memberId === member)) &&
    (repo === null || repos.some((row) => row.repo === repo))
  );
}

export class FakeInsightsShelf implements ServerInsightsPort {
  private readonly set = new Map<string, SetPolicy>();

  public constructor(
    private readonly readers: {
      actor: (session: SessionKey) => Promise<Granted | Denied>;
      member: (session: SessionKey) => Promise<Granted | Unidentified>;
    },
  ) {}

  public async filters(
    session: SessionKey,
  ): Promise<ServerAnswer<InsightsFilterChoices, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const { members, insights } = granted.script;
    return {
      ok: true,
      value: {
        members:
          granted.own === null
            ? members.map(({ id, name }) => ({ id, name }))
            : [],
        repos: [
          ...new Set(insights.frictions.map(({ repo }) => repo)),
        ].toSorted(),
      },
    };
  }

  public async frictions(
    session: SessionKey,
    { period, repo, member, search }: InsightsFrictionsFilters,
  ): Promise<ServerAnswer<InsightsFrictions, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const read = granted.own ?? member;
    const since = Date.now() - PERIOD_DAYS[period] * DAY_MS;
    const rows = granted.script.insights.frictions.filter(
      (friction) =>
        Date.parse(friction.at) >= since &&
        (repo === null || friction.repo === repo) &&
        (read === null || friction.memberId === read) &&
        friction.sentence.toLowerCase().includes(search.toLowerCase()),
    );
    return { ok: true, value: { total: rows.length, rows } };
  }

  public async conversations(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsConversations, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const { conversations } = granted.script.insights;
    return {
      ok: true,
      value:
        conversations !== null &&
        holds(
          { members: conversations.byMember, repos: conversations.byRepo },
          { ...filters, member: granted.own ?? filters.member },
        )
          ? conversations
          : NO_CONVERSATIONS,
    };
  }

  public async comments(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsComments, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const { comments } = granted.script.insights;
    return {
      ok: true,
      value:
        comments !== null &&
        holds(
          { members: comments.byMember, repos: comments.byDocument },
          { ...filters, member: granted.own ?? filters.member },
        )
          ? comments
          : NO_COMMENTS,
    };
  }

  public async skills(
    session: SessionKey,
    { level, caller }: InsightsSkillsFilters,
  ): Promise<ServerAnswer<InsightsSkills, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const { skills } = granted.script.insights;
    return {
      ok: true,
      value: {
        skills: skills.skills.filter(
          (skill) =>
            (level === null || skill.level === level) &&
            (caller === null || skill[CALLS[caller]] > 0),
        ),
        flows: skills.flows,
      },
    };
  }

  public async overview(
    session: SessionKey,
  ): Promise<ServerAnswer<InsightsOverview, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const overview = granted.script.insights.overview ?? NO_OVERVIEW;
    return {
      ok: true,
      value: granted.own === null ? overview : { ...overview, stored: null },
    };
  }

  public async load(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsLoad, ForbiddenRefusal>> {
    const granted = await this.reader(session);
    if ("failure" in granted) {
      return granted;
    }
    const load = granted.script.insights.load ?? NO_LOAD;
    return {
      ok: true,
      value: holds(
        { members: load.sharing, repos: load.repos },
        { ...filters, member: granted.own ?? filters.member },
      )
        ? load
        : NO_LOAD,
    };
  }

  public async storage(
    session: SessionKey,
  ): Promise<ServerAnswer<InsightsStorage, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    return { ok: true, value: this.stored(granted) };
  }

  public async storageStatus(
    session: SessionKey,
  ): Promise<ServerAnswer<StorageStatus>> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { alerts } = granted.script.insights;
    return {
      ok: true,
      value: {
        runningOut: alerts.length > 0,
        since:
          alerts
            .map(({ since }) => since)
            .toSorted()
            .at(-1) ?? null,
        detail: granted.account.role === "member" ? null : alerts,
      },
    };
  }

  public async previewStoragePolicy(
    session: SessionKey,
    { kind }: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const { leaving } = granted.script.insights;
    return {
      ok: true,
      value: { ...leaving, revision: this.revisionOf(granted, kind) },
    };
  }

  public async setStoragePolicy(
    session: SessionKey,
    {
      kind,
      keep,
      maxAgeDays,
      maxBytes,
      confirmed,
      revision,
    }: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    if (this.revisionOf(granted, kind) !== revision) {
      return { ok: false, failure: "refused", reason: "policy-changed" };
    }
    if (!confirmed && granted.script.insights.leaving.count > 0) {
      return { ok: false, failure: "refused", reason: "confirmation-needed" };
    }
    const next = revision + 1;
    this.set.set(kind, { keep, maxAgeDays, maxBytes, revision: next });
    return { ok: true, value: { revision: next } };
  }

  private async reader(session: SessionKey): Promise<Reader | Denied> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { script, account } = granted;
    if (account.role !== "member") {
      return { script, account, own: null };
    }
    return script.features.includes(INSIGHTS_MINE_FEATURE)
      ? { script, account, own: memberIdOf(account.email) }
      : FORBIDDEN;
  }

  private stored({ script }: Granted): InsightsStorage {
    const storage = script.insights.storage ?? NO_STORAGE;
    return {
      ...storage,
      kinds: storage.kinds.map((stored) => ({
        ...stored,
        policy: this.set.get(stored.kind) ?? stored.policy,
      })),
    };
  }

  private revisionOf(granted: Granted, kind: string): number {
    const stored = this.stored(granted).kinds.find((one) => one.kind === kind);
    return (this.set.get(kind) ?? stored?.policy)?.revision ?? 1;
  }
}
