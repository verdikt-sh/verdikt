import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import type {
  SyncNumberedWrite,
  SyncPageUploaded,
  SyncResendHistory,
  SyncResendState,
  SyncRollback,
  SyncSeenEpoch,
  SyncStage,
  SyncUnansweredNumber,
  SyncUploadState,
  SyncUploadTotals,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  backoffMs,
  RESEND_AGAIN,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";

export const NEVER_RESENT: SyncResendHistory = {
  inARow: 0,
  startedAt: null,
  owedAt: null,
  endedAt: null,
};

function uploadFrom(since: Date | null): SyncUploadState {
  return {
    since,
    phase: "tasks",
    after: null,
    tasks: { sent: 0, total: 0 },
    documents: { sent: 0, total: 0 },
  };
}

function started(upload: SyncUploadState): boolean {
  return (
    upload.phase !== "tasks" ||
    upload.after !== null ||
    upload.tasks.sent > 0 ||
    upload.documents.sent > 0
  );
}

export interface SyncOrganisationProps {
  orgId: string;
  owner: string;
  attached: boolean;
  stage: SyncStage;
  upload: SyncUploadState | null;
  lastMutationId: number;
  unanswered: readonly SyncUnansweredNumber[] | null;
  provenFrom: number | null;
  cursor: number;
  seen: SyncSeenEpoch | null;
  resend: SyncResendState | null;
  resends: SyncResendHistory;
  lastSyncedAt: Date | null;
  detachedAt: Date | null;
  leavingAt: Date | null;
}

export interface AttachSyncOrganisationInput extends Pick<
  SyncOrganisationProps,
  "orgId" | "owner"
> {
  clientId: string;
  at: Date;
}

export class SyncOrganisationAggregate extends Entity<SyncOrganisationProps> {
  public static attach(
    input: AttachSyncOrganisationInput,
  ): SyncOrganisationAggregate {
    return new SyncOrganisationAggregate({
      id: input.clientId,
      props: {
        orgId: input.orgId,
        owner: input.owner,
        attached: true,
        stage: "restamping",
        upload: uploadFrom(null),
        lastMutationId: 0,
        unanswered: [],
        provenFrom: null,
        cursor: 0,
        seen: null,
        resend: null,
        resends: NEVER_RESENT,
        lastSyncedAt: null,
        detachedAt: null,
        leavingAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get writer(): SyncWriter {
    return { orgId: this.props.orgId, owner: this.props.owner };
  }

  public get clientId(): string {
    return this.id;
  }

  public get attached(): boolean {
    return this.props.attached;
  }

  public get stage(): SyncStage {
    return this.props.stage;
  }

  public get upload(): SyncUploadState | null {
    return this.props.upload;
  }

  public get uploadSince(): Date | null {
    const since = this.props.upload?.since ?? null;
    return since === null && this.props.detachedAt !== null
      ? new Date(0)
      : since;
  }

  public get lastMutationId(): number {
    return this.props.lastMutationId;
  }

  public get unanswered(): readonly SyncUnansweredNumber[] | null {
    return this.props.unanswered;
  }

  public get provenFrom(): number | null {
    return this.props.provenFrom;
  }

  public get proofStart(): number {
    return Math.min(this.provenFrom ?? this.props.cursor, this.props.cursor);
  }

  public get cursor(): number {
    return this.props.cursor;
  }

  public get seen(): SyncSeenEpoch | null {
    return this.props.seen;
  }

  public get resend(): SyncResendState | null {
    return this.props.resend;
  }

  public get resends(): SyncResendHistory {
    return this.props.resends;
  }

  public get mustQueue(): boolean {
    return this.props.resend?.phase === "queueing";
  }

  public get owesResend(): boolean {
    return this.props.resends.owedAt !== null;
  }

  public get readsFirst(): boolean {
    return this.props.resend?.phase === "reading";
  }

  public get lastSyncedAt(): Date | null {
    return this.props.lastSyncedAt;
  }

  public get detachedAt(): Date | null {
    return this.props.detachedAt;
  }

  public get leavingAt(): Date | null {
    return this.props.leavingAt;
  }

  public isFor({
    orgId,
    owner,
  }: Pick<SyncOrganisationProps, "orgId" | "owner">): boolean {
    return this.props.orgId === orgId && this.props.owner === owner;
  }

  public reattach(at: Date): void {
    const upload = this.props.upload;
    if (!this.props.attached) {
      this.props.upload = uploadFrom(
        upload === null ? this.props.detachedAt : upload.since,
      );
    }
    this.props.attached = true;
    this.props.stage = "restamping";
    this.props.upload ??= uploadFrom(this.props.detachedAt);
    this.touch(at);
  }

  public restamped(at: Date, totals: SyncUploadTotals): void {
    if (this.props.stage !== "restamping") {
      return;
    }
    const upload = this.props.upload;
    if (upload !== null && !started(upload)) {
      this.props.upload = {
        ...upload,
        tasks: { sent: 0, total: totals.tasks },
        documents: { sent: 0, total: totals.documents },
      };
    }
    this.props.stage = "uploading";
    this.touch(at);
  }

  public pageUploaded({
    position,
    lastMutationId,
    sent,
    at,
  }: SyncPageUploaded): void {
    const upload = this.props.upload ?? uploadFrom(null);
    this.props.upload = {
      ...upload,
      ...position,
      tasks: { ...upload.tasks, sent: upload.tasks.sent + sent.tasks },
      documents: {
        ...upload.documents,
        sent: upload.documents.sent + sent.documents,
      },
    };
    this.pushed(lastMutationId, at);
  }

  public uploadFinished(at: Date): void {
    this.props.stage = "live";
    this.props.upload = null;
    this.props.lastSyncedAt = at;
    this.touch(at);
  }

  public pushed(lastMutationId: number, at: Date): void {
    this.props.lastMutationId = lastMutationId;
    this.touch(at);
  }

  public synced(at: Date): void {
    this.props.lastSyncedAt = at;
    this.touch(at);
  }

  public pulled(cursor: number, at: Date): void {
    this.props.cursor = cursor;
    this.props.lastSyncedAt = at;
    this.touch(at);
  }

  public replay(at: Date): void {
    this.props.cursor = 0;
    this.touch(at);
  }

  public saw(epoch: SyncSeenEpoch): void {
    this.props.seen = epoch;
  }

  public rolledBack({
    epoch,
    lastMutationId,
    reached,
    at,
  }: SyncRollback): boolean {
    this.props.seen = epoch;
    if (lastMutationId !== null) {
      this.realign(lastMutationId);
    }
    if (reached !== null) {
      this.rewind(reached);
    }
    this.props.resends = {
      ...this.props.resends,
      owedAt: this.props.resends.owedAt ?? this.nextResendAt(at),
    };
    this.touch(at);
    return this.startOwed(at);
  }

  public startOwed(at: Date): boolean {
    const { owedAt, startedAt } = this.props.resends;
    const clockWentBack = startedAt !== null && startedAt > at;
    if (owedAt === null || (owedAt > at && !clockWentBack)) {
      return false;
    }
    if (this.props.stage === "uploading") {
      this.props.stage = "live";
      this.props.upload = null;
    }
    this.props.resends = {
      ...this.props.resends,
      inARow: this.resentLately(at) ? this.props.resends.inARow + 1 : 1,
      startedAt: at,
      owedAt: null,
    };
    this.props.resend = {
      phase: "queueing",
      total: { tasks: 0, documents: 0 },
    };
    this.props.cursor = 0;
    this.touch(at);
    return true;
  }

  public queuedAgain(at: Date): void {
    if (this.props.resend !== null) {
      this.props.resend = { ...this.props.resend, phase: "reading" };
      this.props.cursor = 0;
      this.touch(at);
    }
  }

  public sendsAgain(at: Date, total: SyncUploadTotals): void {
    if (this.readsFirst) {
      this.props.resend = { phase: "sending", total };
      this.touch(at);
    }
  }

  public sentAgain(at: Date): boolean {
    if (this.props.resend?.phase !== "sending") {
      return false;
    }
    this.props.resend = null;
    this.props.resends = { ...this.props.resends, endedAt: at };
    this.touch(at);
    return true;
  }

  public rewind(cursor: number): void {
    this.props.cursor = Math.min(this.props.cursor, cursor);
  }

  public keepProof(): boolean {
    if (this.provenFrom !== null) {
      return false;
    }
    this.props.provenFrom = this.props.cursor;
    return true;
  }

  public sending(writes: readonly SyncNumberedWrite[]): boolean {
    if (this.props.unanswered === null) {
      return false;
    }
    const byId = new Map(
      this.props.unanswered.map((number) => [number.id, number]),
    );
    let changed = false;
    for (const { id, write } of writes) {
      const known = byId.get(id);
      const carried =
        known === undefined || known.write === write ? write : null;
      if (known === undefined || known.write !== carried) {
        byId.set(id, { id, write: carried });
        changed = true;
      }
    }
    this.props.unanswered = [...byId.values()];
    return changed;
  }

  public doubts({ id, write }: SyncNumberedWrite): boolean {
    const number = this.props.unanswered?.find((known) => known.id === id);
    return number?.write !== write;
  }

  public realign(lastMutationId: number): void {
    this.props.lastMutationId = lastMutationId;
    this.props.unanswered = (this.props.unanswered ?? []).filter(
      ({ id }) => id > lastMutationId,
    );
    if (this.props.unanswered.length === 0) {
      this.props.provenFrom = null;
    }
  }

  public detaching(at: Date): void {
    if (!this.props.attached) {
      return;
    }
    const { upload } = this.props;
    this.props.upload = uploadFrom(upload === null ? at : upload.since);
    this.props.stage = "restamping";
    this.touch(at);
  }

  public detach(at: Date): void {
    if (!this.props.attached) {
      return;
    }
    this.props.attached = false;
    this.props.detachedAt = at;
    this.touch(at);
  }

  public leave(at: Date): void {
    this.detach(at);
    this.props.leavingAt ??= at;
  }

  private resentLately(at: Date): boolean {
    const { startedAt } = this.props.resends;
    return (
      startedAt !== null &&
      at.getTime() - startedAt.getTime() < 2 * RESEND_AGAIN.ceilingMs
    );
  }

  private nextResendAt(at: Date): Date {
    const { startedAt, inARow } = this.props.resends;
    if (startedAt === null || startedAt > at || !this.resentLately(at)) {
      return at;
    }
    const wait = backoffMs(RESEND_AGAIN, { attempts: inARow, random: 0.5 });
    return new Date(Math.max(at.getTime(), startedAt.getTime() + wait));
  }
}
