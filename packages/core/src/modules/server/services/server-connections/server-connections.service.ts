import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { Turn } from "@repo/core/modules/server/domain/server/server-call.types";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import type {
  ServerIncompatibility,
  ServerLink,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";

export interface ConnectionState {
  readonly orgId: string;
  readonly generation: number;
  readonly openedInThisLaunch: boolean;
  session: ServerSession;
  link: ServerLink;
  reach: number;
  offerSeenIn: number | null;
  incompatibility: ServerIncompatibility | null;
  checking: Promise<void> | null;
  checkedInThisLaunch: Promise<void> | null;
}

interface KeptConnection {
  orgId: string;
  session: ServerSession;
  incompatibility: ServerIncompatibility | null;
}

@Injectable()
export class ServerConnectionsService {
  private readonly states = new Map<string, ConnectionState>();
  private readonly touched = new Map<string, number>();
  private changes = 0;
  private reaches = 0;
  private loaded = false;
  private loading: Promise<void> | null = null;

  public constructor(
    private readonly kept: SessionSecretService,
    private readonly events: EventBus,
  ) {}

  public async all(): Promise<ConnectionState[]> {
    await this.load();
    return [...this.states.values()];
  }

  public async get(orgId: string): Promise<ConnectionState | null> {
    await this.load();
    return this.peek(orgId);
  }

  public async hasUnreadable(): Promise<boolean> {
    await this.load();
    return !this.loaded && this.kept.unreadable();
  }

  public peek(orgId: string): ConnectionState | null {
    return this.states.get(orgId) ?? null;
  }

  public open(orgId: string, session: ServerSession): void {
    this.touch(orgId);
    const state: ConnectionState = {
      ...this.stateOf({ orgId, session, incompatibility: null }),
      openedInThisLaunch: true,
      checkedInThisLaunch: Promise.resolve(),
    };
    this.states.set(orgId, state);
    this.setLink(state, "reachable");
    state.offerSeenIn = state.reach;
  }

  public setLink(state: ConnectionState, link: ServerLink): void {
    if (link === "reachable" && state.link !== link) {
      this.renewReach(state);
    }
    state.link = link;
  }

  public renewReaches(): void {
    for (const state of this.states.values()) {
      this.renewReach(state);
    }
  }

  public remove(orgId: string): ConnectionState | null {
    const removed = this.peek(orgId);
    this.touch(orgId);
    this.states.delete(orgId);
    return removed;
  }

  public mark(): number {
    return this.changes;
  }

  public touchedSince(orgId: string, mark: number): boolean {
    return (this.touched.get(orgId) ?? -1) > mark;
  }

  public turn(state: ConnectionState): Turn {
    return {
      orgId: state.orgId,
      session: state.session,
      generation: state.generation,
    };
  }

  public isCurrent(turn: Turn): boolean {
    return this.peek(turn.orgId)?.generation === turn.generation;
  }

  private renewReach(state: ConnectionState): void {
    this.reaches += 1;
    state.reach = this.reaches;
  }

  private touch(orgId: string): void {
    this.changes += 1;
    this.touched.set(orgId, this.changes);
  }

  private load(): Promise<void> {
    if (this.loaded) {
      return Promise.resolve();
    }
    this.loading ??= this.readKept().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async readKept(): Promise<void> {
    const found = await this.kept.read();
    if (found.state === "kept") {
      this.loaded = true;
      for (const [orgId, { session, incompatibility }] of found.kept) {
        if (!this.touched.has(orgId)) {
          this.states.set(
            orgId,
            this.stateOf({ orgId, session, incompatibility }),
          );
        }
      }
    }
    if (found.recovered) {
      for (const orgId of this.states.keys()) {
        this.events.publish(new ServerStateChangedEvent(orgId, true));
      }
    }
  }

  private stateOf({
    orgId,
    session,
    incompatibility,
  }: KeptConnection): ConnectionState {
    return {
      orgId,
      generation: this.changes,
      openedInThisLaunch: false,
      session,
      link: "unchecked",
      reach: 0,
      offerSeenIn: null,
      incompatibility,
      checking: null,
      checkedInThisLaunch: null,
    };
  }
}
