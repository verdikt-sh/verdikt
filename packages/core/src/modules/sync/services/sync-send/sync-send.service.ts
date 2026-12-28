import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { PUSH_MUTATIONS_MAX } from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import {
  SYNC_UPLOAD_PHASES,
  type SyncUploadPhase,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { RESTED_AFTER_MS } from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { SYNCED_KINDS } from "@repo/core/modules/sync/domain/synced-kind/synced-kind.catalog";
import { UNSENT_RULES } from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import type { UnsentReason } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import type { SyncPass } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import {
  type SendTarget,
  SyncIsolateService,
  triedKeyOf,
} from "@repo/core/modules/sync/services/sync-isolate/sync-isolate.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncResendService } from "@repo/core/modules/sync/services/sync-resend/sync-resend.service";
import {
  SyncRetryService,
  type Trouble,
} from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncSettleService } from "@repo/core/modules/sync/services/sync-settle/sync-settle.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import {
  sentKeyOf,
  SyncUnsentService,
} from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SyncUploadService } from "@repo/core/modules/sync/services/sync-upload/sync-upload.service";

interface Candidate {
  key: string;
  outbox: SyncOutbox;
  entry: SyncOutboxEntry;
  queued: boolean;
}

type Probed = "answered" | "failed" | "not-sent";

function isServerFailure(reason: UnsentReason): boolean {
  return UNSENT_RULES[reason].retry === "soon";
}

function nothing(): Promise<void> {
  return Promise.resolve();
}

@Injectable()
export class SyncSendService {
  public constructor(
    private readonly outboxes: SyncOutboxesService,
    private readonly isolate: SyncIsolateService,
    private readonly uploads: SyncUploadService,
    private readonly unsent: SyncUnsentService,
    private readonly settles: SyncSettleService,
    private readonly retries: SyncRetryService,
    private readonly refusals: SyncRefusalService,
    private readonly resends: SyncResendService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly statuses: SyncStatusService,
  ) {}

  public async send(pass: SyncPass): Promise<void> {
    await this.sendAll(pass);
    if (pass.organisation.mustQueue) {
      pass.cut();
    }
  }

  private async sendAll(pass: SyncPass): Promise<void> {
    const { orgId, organisation } = pass;
    const trouble = this.retries.troubleOf(orgId);
    if (trouble !== null && !(await this.probe(pass, trouble))) {
      return;
    }
    if (this.retries.sendsHeld(orgId)) {
      return;
    }
    const uploaded =
      organisation.stage !== "uploading" ||
      (await this.uploads.upload(pass, () => this.drainContentless(pass)));
    if (uploaded && (await this.drain(pass, SYNC_UPLOAD_PHASES))) {
      await this.unsent.prune(organisation.writer);
      this.retries.sendsPassed(orgId);
      if (!(await this.unsent.triesSoon(organisation.writer))) {
        await this.resends.sent(organisation);
      }
    }
  }

  private async drainContentless(pass: SyncPass): Promise<void> {
    await this.drain(
      pass,
      SYNC_UPLOAD_PHASES.filter(
        (phase) => !SYNCED_KINDS[this.outboxes.of(phase).name].carriesContent,
      ),
    );
  }

  private async drain(
    pass: SyncPass,
    phases: readonly SyncUploadPhase[],
  ): Promise<boolean> {
    for (const phase of phases) {
      if (!(await this.drainOne(pass, this.outboxes.of(phase)))) {
        return false;
      }
    }
    return true;
  }

  private async drainOne(pass: SyncPass, outbox: SyncOutbox): Promise<boolean> {
    const { organisation, orgId, signal } = pass;
    const sent = new Set<string>();
    const target = this.targetOf(pass, { outbox, sent });
    while (!signal.aborted) {
      if (this.retries.sendsHeld(orgId)) {
        return false;
      }
      const { entries, first } = await this.unsent.sendable(
        organisation.writer,
        { outbox, limit: PUSH_MUTATIONS_MAX, sent },
      );
      if (entries.length === 0) {
        return true;
      }
      const goesOn = await this.isolate.send(pass, {
        target,
        entries,
        counts:
          first ||
          entries.every(
            (entry) =>
              !this.retries.hasFailed(orgId, triedKeyOf(outbox, entry)),
          ),
      });
      await this.organisations.save(organisation);
      await this.statuses.show();
      if (!goesOn) {
        return false;
      }
    }
    return false;
  }

  private targetOf(
    pass: SyncPass,
    { outbox, sent }: { outbox: SyncOutbox; sent: Set<string> },
  ): SendTarget {
    const { writer, orgId } = pass.organisation;
    const { name } = outbox;
    return {
      outbox,
      passed: (entries) => this.settles.acknowledge(writer, { name, entries }),
      dropped: (entries) => this.settles.drop(writer, { name, entries }),
      givenBack: async (refused) => {
        await this.settles.drop(writer, {
          name,
          entries: refused.map(({ entry }) => entry),
        });
        this.refusals.answered(
          orgId,
          refused.flatMap(({ answer }) => answer ?? []),
        );
      },
      answered: () => {},
      unsent: async (failed) => {
        if (failed.length === 0) {
          return;
        }
        for (const { entry } of failed) sent.add(sentKeyOf(entry));
        const told = await this.unsent.failed(writer, { name, failed });
        this.refusals.answered(
          orgId,
          failed.flatMap(({ entry, answer }) =>
            answer !== null && told.has(entry.args.id) ? [answer] : [],
          ),
        );
      },
      saved: () => this.unsent.serverSaves(writer, RESTED_AFTER_MS.saved),
      meanwhile: () => this.drainContentless(pass),
    };
  }

  private nextTried(
    candidates: readonly Candidate[],
    { trouble: { since, tried }, held }: { trouble: Trouble; held: boolean },
  ): Candidate | null {
    const untried = candidates.filter(({ key }) => !tried.has(key));
    if (held) {
      return (
        untried.find(
          ({ entry }) => Date.parse(entry.args.updatedAt) >= since,
        ) ?? null
      );
    }
    if (untried.length === 0) {
      tried.clear();
    }
    return untried[0] ?? candidates[0] ?? null;
  }

  private async probe(pass: SyncPass, trouble: Trouble): Promise<boolean> {
    const { orgId, organisation, signal } = pass;
    const seen = new Set<string>();
    while (!signal.aborted) {
      const candidates = (await this.candidates(pass)).filter(
        ({ key }) => !seen.has(key),
      );
      if (candidates.length === 0) {
        this.retries.leaveTrouble(orgId);
        return true;
      }
      const next = this.nextTried(candidates, {
        trouble,
        held: this.retries.sendsHeld(orgId),
      });
      if (next === null) {
        return false;
      }
      seen.add(next.key);
      trouble.tried.add(next.key);
      const probed = await this.tryOne(pass, next);
      await this.organisations.save(organisation);
      if (probed === "answered") {
        this.retries.leaveTrouble(orgId);
        await this.unsent.startOver(organisation.writer);
        return true;
      }
      if (probed === "failed") {
        return false;
      }
    }
    return false;
  }

  private async tryOne(
    pass: SyncPass,
    { outbox, entry, queued }: Candidate,
  ): Promise<Probed> {
    const target = this.targetOf(pass, { outbox, sent: new Set() });
    const probed: { as: Probed } = { as: "not-sent" };
    const goesOn = await this.isolate.send(pass, {
      target: {
        ...target,
        answered: () => {
          probed.as = "answered";
        },
        unsent: async (unsent) => {
          const known = unsent.filter(
            ({ answer, reason }) => answer !== null || !isServerFailure(reason),
          );
          if (known.length < unsent.length) {
            probed.as = "failed";
          }
          if (queued) {
            await target.unsent(known);
          }
        },
        saved: nothing,
        meanwhile: nothing,
      },
      entries: [entry],
      counts: false,
    });
    if (!goesOn) {
      return "failed";
    }
    if (probed.as === "failed") {
      this.retries.holdSends(pass.orgId, null);
    }
    return probed.as;
  }

  private async candidates(pass: SyncPass): Promise<Candidate[]> {
    const { writer, stage } = pass.organisation;
    const uploading =
      stage === "uploading" ? await this.uploads.page(pass.organisation) : null;
    const setAside = new Set(
      (await this.unsent.of(writer))
        .filter(
          ({ overtaken, reason }) =>
            overtaken === null && !isServerFailure(reason),
        )
        .map(({ name, rowId, revision }) => `${name}:${rowId}:${revision}`),
    );
    const pages = await Promise.all(
      SYNC_UPLOAD_PHASES.map(async (phase) => {
        const outbox = this.outboxes.of(phase);
        const entries = await outbox.outboxPage(writer, PUSH_MUTATIONS_MAX);
        return entries
          .filter(
            ({ args, revision }) =>
              !setAside.has(`${outbox.name}:${args.id}:${revision}`),
          )
          .map((entry) => ({
            key: triedKeyOf(outbox, entry),
            outbox,
            entry,
            queued: true,
          }));
      }),
    );
    const uploaded =
      uploading?.entries.map((entry) => ({
        key: triedKeyOf(uploading.outbox, entry),
        outbox: uploading.outbox,
        entry,
        queued: false,
      })) ?? [];
    return [...uploaded, ...pages.flat()];
  }
}
