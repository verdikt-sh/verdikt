import type {
  DocumentException,
  DocumentKeepRules,
  KeepingRules,
  KeptDocument,
} from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";
import {
  DocumentKeepingDomainService,
  SMALL_DOCUMENT_BYTES,
} from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { describe, expect, it } from "vitest";

const DOCUMENT: KeptDocument = {
  orgId: "org-1",
  taskId: "task-1",
  documentId: "document-1",
  owner: "grace",
  repoName: "verdikt",
  repoRemote: "github.com/verdikt-sh/verdikt",
};

const DEFAULTS: DocumentKeepRules = {
  ahead: "small",
  documentDays: 7,
  onArchive: 0,
};

const OPENED = new Date("2026-11-03T09:00:00.000Z");

const ARCHIVED = new Date("2026-11-04T09:00:00.000Z");

const SMALL = { size: 10, isReleased: false };

const LARGE = { size: SMALL_DOCUMENT_BYTES + 1, isReleased: false };

const keeping = new DocumentKeepingDomainService();

function rules(
  keep: Partial<DocumentKeepRules> = {},
  others: Partial<KeepingRules> = {},
): KeepingRules {
  return {
    loadOnHover: true,
    byOrganisation: new Map([["org-1", { ...DEFAULTS, ...keep }]]),
    exceptions: [],
    pinnedTasks: new Set(),
    pinnedDocuments: new Set(),
    pickedUp: new Set(),
    ...others,
  };
}

function except(
  act: DocumentException["act"],
  subject: DocumentException["subject"] = { type: "member", id: "grace" },
): DocumentException {
  return { act, subject };
}

function after(days: number, from = OPENED): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

describe("DocumentKeepingDomainService", () => {
  it.each([
    { ahead: "none", missing: SMALL, comes: false },
    { ahead: "small", missing: SMALL, comes: true },
    {
      ahead: "small",
      missing: { ...SMALL, size: SMALL_DOCUMENT_BYTES },
      comes: true,
    },
    { ahead: "small", missing: LARGE, comes: false },
    { ahead: "all", missing: LARGE, comes: true },
    { ahead: "all", missing: { ...SMALL, isReleased: true }, comes: false },
  ] as const)(
    "with $ahead ahead, says whether $missing comes ahead: $comes",
    ({ ahead, missing, comes }) => {
      const kept = keeping.keepingOf(DOCUMENT, rules({ ahead }));

      expect(keeping.comesAhead(missing, kept)).toBe(comes);
    },
  );

  it.each([
    { pinnedTasks: new Set(["task-1"]) },
    { pinnedDocuments: new Set(["document-1"]) },
    { exceptions: [except("always-keep")] },
    { exceptions: [except("always-keep"), except("never-ahead")] },
  ])(
    "brings a kept document ahead whatever its size, and never lets it leave: %o",
    (others) => {
      const kept = keeping.keepingOf(
        DOCUMENT,
        rules({ ahead: "none" }, others),
      );

      expect(keeping.isKept(kept)).toBe(true);
      expect(keeping.comesAhead({ ...LARGE, isReleased: true }, kept)).toBe(
        true,
      );
      expect(
        keeping.leavesAt({ lastOpenedAt: OPENED, archivedAt: ARCHIVED }, kept),
      ).toBeNull();
    },
  );

  it.each([
    { type: "member", id: "grace" },
    { type: "repository", id: "github.com/verdikt-sh/verdikt" },
    { type: "repository", id: "verdikt" },
  ] as const)(
    "never brings the documents of an excepted $type $id ahead nor on hover",
    (subject) => {
      const kept = keeping.keepingOf(
        DOCUMENT,
        rules(
          { ahead: "all" },
          { exceptions: [except("never-ahead", subject)] },
        ),
      );

      expect(keeping.comesAhead(SMALL, kept)).toBe(false);
      expect(keeping.comesOnHover(kept)).toBe(false);
    },
  );

  it("leaves the documents of anyone else out of an exception", () => {
    const kept = keeping.keepingOf(
      DOCUMENT,
      rules(
        {},
        {
          exceptions: [
            except("never-ahead", { type: "member", id: "linus" }),
            except("always-keep", { type: "repository", id: "grace" }),
          ],
        },
      ),
    );

    expect(kept.standing).toBeNull();
    expect(keeping.comesOnHover(kept)).toBe(true);
  });

  it.each([
    { keep: {}, archivedAt: null, leaves: after(7) },
    { keep: { documentDays: null }, archivedAt: null, leaves: null },
    { keep: { onArchive: 0 }, archivedAt: ARCHIVED, leaves: ARCHIVED },
    { keep: { onArchive: 30 }, archivedAt: ARCHIVED, leaves: after(7) },
    {
      keep: { documentDays: 30, onArchive: 7 },
      archivedAt: ARCHIVED,
      leaves: after(7, ARCHIVED),
    },
    {
      keep: { documentDays: null, onArchive: 30 },
      archivedAt: ARCHIVED,
      leaves: after(30, ARCHIVED),
    },
  ])(
    "says when a copy leaves, the earliest of both ends: $keep",
    ({ keep, archivedAt, leaves }) => {
      const kept = keeping.keepingOf(DOCUMENT, rules(keep));

      expect(
        keeping.leavesAt({ lastOpenedAt: OPENED, archivedAt }, kept),
      ).toEqual(leaves);
    },
  );

  it("keeps the documents of a picked-up task however long they stay unopened, until it is archived", () => {
    const kept = keeping.keepingOf(
      DOCUMENT,
      rules({}, { pickedUp: new Set(["task-1"]) }),
    );

    expect(
      keeping.leavesAt({ lastOpenedAt: OPENED, archivedAt: null }, kept),
    ).toBeNull();
    expect(
      keeping.leavesAt({ lastOpenedAt: OPENED, archivedAt: ARCHIVED }, kept),
    ).toEqual(ARCHIVED);
  });

  it("lets a copy leave once its time has come, not before", () => {
    const kept = keeping.keepingOf(DOCUMENT, rules());
    const ages = { lastOpenedAt: OPENED, archivedAt: null };

    expect(
      keeping.isLeaving(
        { ...ages, now: new Date(after(7).getTime() - 1) },
        kept,
      ),
    ).toBe(false);
    expect(keeping.isLeaving({ ...ages, now: after(7) }, kept)).toBe(true);
  });

  it("lets the copies of an archived task leave at once even when its archiving is dated ahead of this device", () => {
    const kept = keeping.keepingOf(DOCUMENT, rules());

    expect(
      keeping.isLeaving(
        { lastOpenedAt: OPENED, archivedAt: ARCHIVED, now: OPENED },
        kept,
      ),
    ).toBe(true);
  });

  it("moves nothing for an organisation whose choices cannot be read", () => {
    const kept = keeping.keepingOf(
      DOCUMENT,
      rules({}, { byOrganisation: new Map() }),
    );

    expect(keeping.comesAhead(SMALL, kept)).toBe(false);
    expect(
      keeping.leavesAt({ lastOpenedAt: OPENED, archivedAt: ARCHIVED }, kept),
    ).toBeNull();
  });
});
