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
import type { SyncPass } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import {
  type SendTarget,
  SyncIsolateService,
  triedKeyOf,
} from "@repo/core/modules/sync/services/sync-isolate/sync-isolate.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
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
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly statuses: SyncStatusService,
  ) {}

  public async send(pass: SyncPass): Promise<void> {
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
        counts: first,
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
    const { orgId, organisation } = pass;
    const candidates = await this.candidates(pass);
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
    const { key, outbox, entry } = next;
    trouble.tried.add(key);
    const { writer } = organisation;
    const reached = { it: false };
    await this.isolate.send(pass, {
      target: {
        outbox,
        passed: async (entries) => {
          reached.it ||= entries.length > 0;
          await this.settles.acknowledge(writer, {
            name: outbox.name,
            entries,
          });
        },
        unsent: async (unsent) => {
          const answered = unsent.filter(({ answer }) => answer !== null);
          reached.it ||= answered.length > 0;
          if (entry.revision >= 0) {
            await this.targetOf(pass, { outbox, sent: new Set() }).unsent(
              answered,
            );
          }
        },
        saved: nothing,
        meanwhile: nothing,
      },
      entries: [entry],
      counts: false,
    });
    await this.organisations.save(organisation);
    if (!reached.it) {
      this.retries.holdSends(orgId, null);
      return false;
    }
    this.retries.leaveTrouble(orgId);
    await this.unsent.startOver(writer);
    return true;
  }

  private async candidates(pass: SyncPass): Promise<Candidate[]> {
    const { writer, stage } = pass.organisation;
    const uploading =
      stage === "uploading" ? await this.uploads.page(pass.organisation) : null;
    const pages = await Promise.all(
      SYNC_UPLOAD_PHASES.map(async (phase) => {
        const outbox = this.outboxes.of(phase);
        const entries = await outbox.outboxPage(writer, PUSH_MUTATIONS_MAX);
        return entries.map((entry) => ({
          key: triedKeyOf(outbox, entry),
          outbox,
          entry,
        }));
      }),
    );
    const uploaded =
      uploading?.entries.map((entry) => ({
        key: triedKeyOf(uploading.outbox, entry),
        outbox: uploading.outbox,
        entry,
      })) ?? [];
    return [...uploaded, ...pages.flat()];
  }
}
