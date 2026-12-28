import { Injectable } from "@nestjs/common";
import { receivesIn } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  isStopped,
  type SyncPass,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncResendService } from "@repo/core/modules/sync/services/sync-resend/sync-resend.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";

function mayPull({
  organisation: { stage, upload, readsFirst },
}: SyncPass): boolean {
  return (
    readsFirst ||
    stage === "live" ||
    (upload !== null && receivesIn(upload.phase))
  );
}

@Injectable()
export class SyncReceiveService {
  private readonly pulling = new WeakMap<SyncPass, Promise<unknown>>();
  private readonly begun = new WeakMap<SyncPass, Promise<boolean>>();

  public constructor(
    private readonly pokes: SyncPokeService,
    private readonly pulls: SyncPullService,
    private readonly retries: SyncRetryService,
    private readonly sync: SyncSessionService,
    private readonly unsent: SyncUnsentService,
    private readonly resends: SyncResendService,
  ) {}

  public async answers(pass: SyncPass): Promise<boolean> {
    const { orgId, organisation, signal } = pass;
    if (await this.sync.reachable(orgId)) {
      return true;
    }
    if (this.retries.pullsHeld(orgId) || this.retries.probesHeld(orgId)) {
      return false;
    }
    this.retries.probed(orgId);
    if (mayPull(pass)) {
      const first = Promise.withResolvers<boolean>();
      const pulled = this.pull(pass, () => {
        first.resolve(true);
      });
      this.begun.set(pass, pulled);
      return Promise.race([first.promise, pulled]);
    }
    const answer = await this.sync.pull({
      identity: organisation.writer,
      window: { after: organisation.cursor, limit: 1 },
      signal,
    });
    if (!answer.ok && !isStopped(signal)) {
      this.retries.holdPulls(
        orgId,
        answer.failure === "busy" ? answer.retryAfterMs : null,
      );
    }
    return answer.ok;
  }

  public async receive(
    pass: SyncPass,
    { sends, open }: { sends: Promise<void>; open: () => void },
  ): Promise<void> {
    const { orgId, organisation, nudge, signal } = pass;
    const lane = { ended: false };
    const ended = Promise.allSettled([sends]).finally(() => {
      lane.ended = true;
    });
    const begun = this.begun.get(pass);
    if (begun !== undefined) {
      open();
      await begun;
    }
    for (;;) {
      const last = lane.ended;
      const heard = nudge.count;
      if (isStopped(signal)) {
        return;
      }
      open();
      if (
        mayPull(pass) &&
        !this.retries.pullsHeld(orgId) &&
        (this.pokes.behind(orgId, organisation.cursor) ||
          this.unsent.awaitingPull(orgId).size > 0)
      ) {
        await this.pull(pass);
      }
      if (last) {
        return;
      }
      await Promise.race([ended, nudge.after(heard)]);
    }
  }

  public inFlight(pass: SyncPass): Promise<unknown> | null {
    return this.pulling.get(pass) ?? null;
  }

  private async pull(
    pass: SyncPass,
    answered = (): void => {},
  ): Promise<boolean> {
    const pulling = this.pullAll(pass, answered);
    this.pulling.set(pass, Promise.allSettled([pulling]));
    try {
      return await pulling;
    } finally {
      this.pulling.delete(pass);
    }
  }

  private async pullAll(
    pass: SyncPass,
    answered: () => void,
  ): Promise<boolean> {
    const { orgId, organisation, nudge, signal } = pass;
    const awaited = this.unsent.awaitingPull(orgId);
    const pulled = await this.pulls.pull({
      organisation,
      signal,
      announced: (reached) => {
        this.pokes.announced(orgId, reached);
        answered();
      },
      failed: (retryAfterMs) => {
        this.retries.holdPulls(orgId, retryAfterMs);
      },
      brought: async (changes) => {
        if (await this.unsent.parentsBack(organisation.writer, changes)) {
          nudge.ring();
        }
      },
    });
    if (organisation.mustQueue) {
      pass.cut();
      return false;
    }
    if (pulled) {
      await this.resends.read(organisation);
      this.pokes.pulled(orgId);
      this.retries.pullsPassed(orgId);
      if (await this.unsent.caughtUp(organisation.writer, awaited)) {
        nudge.ring();
      }
    }
    return pulled;
  }
}
