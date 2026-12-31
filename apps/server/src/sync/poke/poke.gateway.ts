import { type IncomingMessage, type Server, STATUS_CODES } from "node:http";
import type { Duplex } from "node:stream";

import { Inject, Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";
import {
  POKE_CLOSE_CODES,
  POKE_MAX_PAYLOAD_BYTES,
  POKE_PATH,
  POKE_PING_INTERVAL_MS,
  type PokeFrame,
} from "@repo/server-contract/sync-poke";
import { WebSocket, WebSocketServer } from "ws";

import { RetryLater } from "~/access/retry-later";
import type { Viewer, ViewerResolver } from "~/access/viewer";
import { AccountsService } from "~/accounts/accounts.service";
import { AuthService } from "~/auth/auth.service";
import {
  CHANGE_FEED_PORT,
  type ChangeFeedPort,
  type ReachedChange,
} from "~/sync/adapters/change-feed/change-feed.port";
import {
  SYNC_REPOSITORY,
  type SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";

export const POKE_ROUTE = `${SERVER_API_PREFIX}${POKE_PATH}`;

const POKE_BUFFER_LIMIT_BYTES = 64 * 1024;

const POKE_SPACING_MS = { least: 100, perSocket: 5, most: 1000 } as const;

export type PokeNumbers = Pick<SyncRepositoryPort, "reached">;

export type PokeAccounts = Pick<
  AccountsService,
  "organizationId" | "signedInDevices"
>;

export interface PokeAttachOptions {
  server: Server;
  pingIntervalMs: number;
}

type Upgrade = [request: IncomingMessage, socket: Duplex, head: Buffer];

interface RefusalOptions {
  status: number;
  headers?: Record<string, string>;
}

interface Peer {
  socket: WebSocket;
  deviceId: string;
  organizationId: string;
  alive: boolean;
  sent: number;
}

interface Spacing {
  timer: NodeJS.Timeout;
  waiting: ReachedChange | null;
}

export function pokeSpacingMs(sockets: number): number {
  const { least, perSocket, most } = POKE_SPACING_MS;
  return Math.min(Math.max(sockets * perSocket, least), most);
}

function pathOf(request: IncomingMessage): string | null {
  return URL.parse(request.url ?? "/", "http://poke.invalid")?.pathname ?? null;
}

function refuse(
  socket: Duplex,
  { status, headers = {} }: RefusalOptions,
): void {
  const lines = Object.entries({
    ...headers,
    connection: "close",
    "content-length": "0",
  }).map(([name, value]) => `${name}: ${value}\r\n`);
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}\r\n${lines.join("")}\r\n`,
  );
}

@Injectable()
export class PokeGateway {
  readonly #server = new WebSocketServer({
    noServer: true,
    maxPayload: POKE_MAX_PAYLOAD_BYTES,
  });

  readonly #peers = new Set<Peer>();

  readonly #spacings = new Map<string, Spacing>();

  #round: NodeJS.Timeout | null = null;

  #open = false;

  #checkingDevices = false;

  #pingIntervalMs = POKE_PING_INTERVAL_MS;

  public constructor(
    @Inject(CHANGE_FEED_PORT) feed: ChangeFeedPort,
    @Inject(SYNC_REPOSITORY) private readonly repository: PokeNumbers,
    @Inject(AccountsService) private readonly accounts: PokeAccounts,
    @Inject(AuthService) private readonly auth: ViewerResolver,
    private readonly logger: LoggingService,
  ) {
    feed.onReached((reached) => {
      this.announce(reached);
    });
  }

  public attach({ server, pingIntervalMs }: PokeAttachOptions): void {
    this.#pingIntervalMs = pingIntervalMs;
    server.on("upgrade", (...upgrade: Upgrade) => {
      this.upgrade(upgrade).catch((error: unknown) => {
        this.logger.error("a poke upgrade failed", { err: error });
        upgrade[1].destroy();
      });
    });
  }

  public open(): void {
    if (this.#open) {
      return;
    }
    this.#open = true;
    this.#round = setInterval(() => {
      void this.pingRound();
    }, this.#pingIntervalMs);
  }

  public close(): void {
    this.#open = false;
    if (this.#round !== null) {
      clearInterval(this.#round);
      this.#round = null;
    }
    for (const { timer } of this.#spacings.values()) {
      clearTimeout(timer);
    }
    this.#spacings.clear();
    for (const peer of this.#peers) {
      peer.socket.terminate();
    }
    this.#peers.clear();
    this.#server.close();
  }

  private async upgrade([request, socket, head]: Upgrade): Promise<void> {
    socket.on("error", () => {
      socket.destroy();
    });
    if (pathOf(request) !== POKE_ROUTE) {
      refuse(socket, { status: 400 });
      return;
    }
    let viewer: Viewer | null = null;
    try {
      viewer = this.#open ? await this.viewerOf(request) : null;
    } catch (error) {
      this.logger.error("a poke socket could not be authenticated", {
        err: error,
      });
      refuse(socket, { status: 500 });
      return;
    }
    if (!this.#open) {
      const refusal = RetryLater.migrating();
      refuse(socket, {
        status: refusal.status,
        headers: { "retry-after": RetryLater.headerOf(refusal) },
      });
      return;
    }
    if (viewer === null) {
      refuse(socket, { status: 401 });
      return;
    }
    const accepted = viewer;
    this.#server.handleUpgrade(request, socket, head, (opened) => {
      void this.connect(opened, accepted);
    });
  }

  private viewerOf(request: IncomingMessage): Promise<Viewer | null> {
    const { authorization } = request.headers;
    return authorization === undefined
      ? Promise.resolve(null)
      : this.auth.resolveViewer(new Headers({ authorization }));
  }

  private async connect(socket: WebSocket, viewer: Viewer): Promise<void> {
    const peer: Peer = {
      socket,
      deviceId: viewer.sessionId,
      organizationId: this.accounts.organizationId(),
      alive: true,
      sent: -1,
    };
    this.#peers.add(peer);
    socket.on("pong", () => {
      peer.alive = true;
    });
    socket.on("error", () => {
      socket.terminate();
    });
    socket.on("close", () => {
      this.#peers.delete(peer);
    });
    try {
      this.send(peer, await this.repository.reached(peer.organizationId));
    } catch (error) {
      this.logger.error("a poke socket could not read the reached number", {
        err: error,
      });
      socket.terminate();
    }
  }

  private announce(reached: ReachedChange): void {
    if (!this.#open) {
      return;
    }
    const spacing = this.#spacings.get(reached.organizationId);
    if (spacing === undefined) {
      this.space(reached.organizationId, this.broadcast(reached));
    } else if (spacing.waiting === null || reached.seq > spacing.waiting.seq) {
      spacing.waiting = reached;
    }
  }

  private space(organizationId: string, sockets: number): void {
    const spacing: Spacing = {
      waiting: null,
      timer: setTimeout(() => {
        this.#spacings.delete(organizationId);
        if (spacing.waiting !== null) {
          this.announce(spacing.waiting);
        }
      }, pokeSpacingMs(sockets)),
    };
    this.#spacings.set(organizationId, spacing);
  }

  private broadcast(reached: ReachedChange): number {
    let sockets = 0;
    for (const peer of this.#peers) {
      if (peer.organizationId === reached.organizationId) {
        sockets += 1;
        this.send(peer, reached.seq);
      }
    }
    return sockets;
  }

  private send(peer: Peer, seq: number): void {
    if (
      seq <= peer.sent ||
      peer.socket.readyState !== WebSocket.OPEN ||
      peer.socket.bufferedAmount > POKE_BUFFER_LIMIT_BYTES
    ) {
      return;
    }
    peer.sent = seq;
    const frame: PokeFrame = { seq };
    peer.socket.send(JSON.stringify(frame));
  }

  private async pingRound(): Promise<void> {
    const live: Peer[] = [];
    for (const peer of this.#peers) {
      if (peer.alive) {
        peer.alive = false;
        peer.socket.ping();
        live.push(peer);
      } else {
        this.#peers.delete(peer);
        peer.socket.terminate();
      }
    }
    if (this.#checkingDevices) {
      return;
    }
    this.#checkingDevices = true;
    try {
      const signedIn = await this.accounts.signedInDevices(
        live.map((peer) => peer.deviceId),
      );
      for (const peer of live) {
        if (!signedIn.has(peer.deviceId)) {
          peer.socket.close(POKE_CLOSE_CODES.SIGNED_OUT, "signed out");
        }
      }
    } catch (error) {
      this.logger.error("the poke sockets' devices could not be read", {
        err: error,
      });
    } finally {
      this.#checkingDevices = false;
    }
  }
}
