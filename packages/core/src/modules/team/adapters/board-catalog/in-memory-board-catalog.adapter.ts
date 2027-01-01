import { createHash } from "node:crypto";

import type { ClockPort } from "@repo/core/modules/clock/adapters/clock/clock.port";
import type { TaskActivity } from "@repo/core/modules/task-activity/task-activity.service";
import type {
  BoardCatalogPort,
  CatalogMember,
} from "@repo/core/modules/team/adapters/board-catalog/board-catalog.port";
import type {
  Card,
  CardDocuments,
  MemberTaskDetail,
  ShownMemberDocument,
} from "@repo/core/modules/team/domain/board/board.types";
import type { BoardPulsePort } from "@repo/core/modules/team/services/board/board-pulse.port";
import { documentKindOf } from "@repo/server-contract/document-path";

const MEMBERS_AT_MOST = 50;

const MINUTE_MS = 60_000;

const DOCUMENT_TEXTS = [
  [
    "plan.md",
    "# Plan\n\nShip the change in three small steps, each one tested.\n",
  ],
  [
    "research.md",
    "# Research\n\nHow the code reads and writes this today, file by file.\n",
  ],
  [
    "design.md",
    "# Design\n\nThe end state, the open questions and the patterns to follow.\n",
  ],
  [
    "notes.md",
    "# Notes\n\nWhat came up while working, kept for the next session.\n",
  ],
  [
    "review.md",
    "# Review\n\nWhat the review found, and what was fixed since.\n",
  ],
].map(([path = "", text = ""]) => {
  const bytes = new TextEncoder().encode(text);
  return {
    path,
    bytes,
    contentHash: createHash("sha256").update(bytes).digest("hex"),
  };
});

const MEMBER_NAMES = [
  "Ada",
  "Alan",
  "Grace",
  "Edsger",
  "Barbara",
  "Donald",
  "Margaret",
  "Ken",
  "Frances",
  "Dennis",
  "Radia",
  "Linus",
  "Hedy",
  "Guido",
  "Katherine",
  "Bjarne",
  "Sophie",
  "John",
  "Annie",
  "Niklaus",
];

const TASK_TITLES = [
  "Fix the login redirect",
  "Speed up the board",
  "Add dark mode to settings",
  "Write the sync runbook",
  "Trim the bundle",
  "Refactor the pull loop",
  "Polish the empty states",
  "Review the comment anchors",
  "Cache the directory",
  "Document the window rules",
];

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, "0");
}

function memberName(index: number): string {
  const names = MEMBER_NAMES.length;
  const name = MEMBER_NAMES[index % names] ?? "";
  return index < names ? name : `${name} ${Math.floor(index / names) + 1}`;
}

function taskTitle(index: number): string {
  const titles = TASK_TITLES.length;
  const title = TASK_TITLES[index % titles] ?? "";
  return index < titles
    ? title
    : `${title} (${Math.floor(index / titles) + 1})`;
}

const ACTIVITIES: readonly (TaskActivity | null)[] = [
  {
    flow: {
      name: "ship",
      personal: false,
      status: "running",
      step: "review",
      round: 2,
      index: 4,
      count: 8,
      paused: false,
    },
    sessions: 3,
    working: 1,
    needsInput: 0,
    failed: 0,
    unread: 0,
  },
  {
    flow: {
      name: "hotfix",
      personal: false,
      status: "failed",
      step: "review",
      round: 0,
      index: 1,
      count: 2,
      paused: false,
    },
    sessions: 2,
    working: 0,
    needsInput: 0,
    failed: 1,
    unread: 0,
  },
  {
    flow: {
      name: "ship",
      personal: false,
      status: "waiting",
      step: "ask",
      round: 0,
      index: 5,
      count: 8,
      paused: false,
    },
    sessions: 2,
    working: 0,
    needsInput: 1,
    failed: 0,
    unread: 0,
  },
  {
    flow: null,
    sessions: 2,
    working: 1,
    needsInput: 0,
    failed: 0,
    unread: 0,
  },
  {
    flow: {
      name: "ship",
      personal: false,
      status: "success",
      step: null,
      round: 0,
      index: 8,
      count: 8,
      paused: false,
    },
    sessions: 1,
    working: 0,
    needsInput: 0,
    failed: 0,
    unread: 0,
  },
  {
    flow: {
      name: null,
      personal: true,
      status: "running",
      step: null,
      round: 0,
      index: 1,
      count: 4,
      paused: false,
    },
    sessions: 1,
    working: 1,
    needsInput: 0,
    failed: 0,
    unread: 0,
  },
  null,
];

function activityOf(index: number): TaskActivity | null {
  return ACTIVITIES[index % ACTIVITIES.length] ?? null;
}

function allHere(count: number): CardDocuments {
  return {
    count,
    awayBytes: 0,
    isLoading: false,
    keptUntil: null,
    isPinned: false,
  };
}

export class InMemoryBoardCatalogAdapter
  implements BoardCatalogPort, BoardPulsePort
{
  readonly #members: CatalogMember[];
  readonly #cards: Card[];
  readonly #bornAt: Date;

  public constructor(
    count: number,
    private readonly clock: ClockPort,
  ) {
    this.#bornAt = clock.now();
    this.#members = Array.from(
      { length: Math.min(MEMBERS_AT_MOST, count) },
      (_, index) => ({
        id: `0193f5a0-7c1e-7b00-8000-${hex(index, 12)}`,
        name: memberName(index),
        you: index === 0,
      }),
    );
    this.#cards = Array.from({ length: count }, (_, index) => ({
      taskId: `0193f5a0-7c1e-7a00-8000-${hex(index, 12)}`,
      memberId: this.#members[index % this.#members.length]?.id ?? "",
      title: taskTitle(index),
      documents: allHere(1 + (index % DOCUMENT_TEXTS.length)),
      changedAt: this.minutesAgo(index),
      activity: activityOf(index),
    }));
  }

  public members(): CatalogMember[] {
    return [...this.#members];
  }

  public cards(): Card[] {
    return this.#cards.map((card) => ({ ...card }));
  }

  public task(taskId: string): MemberTaskDetail | null {
    const index = this.#cards.findIndex((card) => card.taskId === taskId);
    const card = this.#cards[index];
    if (card === undefined) {
      return null;
    }
    const member = this.#members.find(({ id }) => id === card.memberId);
    return {
      task: {
        taskId: card.taskId,
        title: card.title,
        repoName: "verdikt",
        repoRemote: "github.com/verdikt-sh/verdikt",
        branch: `feat/task-${index}`,
        state: "on",
        createdAt: this.minutesAgo(index + 60),
        archivedAt: null,
      },
      member: { id: card.memberId, name: member?.name ?? "" },
      activity: card.activity,
      documents: this.documentsOf({ card, index }),
    };
  }

  public content(contentHash: string): Uint8Array | null {
    const text = DOCUMENT_TEXTS.find(
      (document) => document.contentHash === contentHash,
    );
    return text === undefined ? null : Uint8Array.from(text.bytes);
  }

  public pulse(): string[] {
    const [card] = this.#cards;
    if (card === undefined) {
      return [];
    }
    card.documents = allHere(
      1 + (card.documents.count % DOCUMENT_TEXTS.length),
    );
    card.changedAt = this.clock.now();
    return [card.taskId];
  }

  private documentsOf({
    card,
    index,
  }: {
    card: Card;
    index: number;
  }): ShownMemberDocument[] {
    return DOCUMENT_TEXTS.slice(0, card.documents.count).map(
      (text, position) => ({
        id: `0193f5a0-7c1e-7c00-8000-${hex(index * DOCUMENT_TEXTS.length + position, 12)}`,
        path: text.path,
        kind: documentKindOf(text.path) ?? "other-file",
        size: text.bytes.length,
        updatedAt: position === 0 ? card.changedAt : this.minutesAgo(index + 1),
        openComments: position === 0 ? index % 3 : 0,
        contentHash: text.contentHash,
        title: null,
        excerpt: null,
        keeping: {
          isAway: false,
          isLoading: false,
          keptUntil: null,
          isPinned: false,
        },
      }),
    );
  }

  private minutesAgo(minutes: number): Date {
    return new Date(this.#bornAt.getTime() - minutes * MINUTE_MS);
  }
}
