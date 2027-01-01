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
  ServerAnswer,
  ServerInsightsPort,
  SessionKey,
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

const CALLS = {
  person: "byPerson",
  flow: "byFlow",
  agent: "byAgent",
} as const;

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
  public constructor(
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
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

  private async reader(session: SessionKey): Promise<Reader | Denied> {
    const granted = await this.member(session);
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
}
