import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { Client, type Notification } from "pg";
import { z } from "zod";

import {
  SYNC_CHANNEL,
  syncNotificationSchema,
} from "~/libs/postgres/sync-sequence";

import type {
  ChangeFeedLifecycle,
  ChangeFeedPort,
  ReachedChange,
} from "./change-feed.port";

export interface PostgresChangeFeedOptions {
  connectionString: string;
  reconnectDelayMs?: number;
  heartbeatIntervalMs?: number;
}

const RECONNECT_DELAY_MS = 1000;

const HEARTBEAT_INTERVAL_MS = 30_000;

export const CHANGE_FEED_APPLICATION_NAME = "verdikt-change-feed";

const counterRowSchema = z.object({
  org_id: z.string(),
  sync_seq: z.string(),
});

export class PostgresChangeFeedAdapter
  implements ChangeFeedPort, ChangeFeedLifecycle
{
  readonly #listeners: ((reached: ReachedChange) => void)[] = [];

  #client: Client | null = null;

  #listening = false;

  #reconnect: NodeJS.Timeout | null = null;

  #heartbeat: NodeJS.Timeout | null = null;

  #stopped = true;

  public constructor(
    private readonly options: PostgresChangeFeedOptions,
    private readonly logger: LoggerPort,
  ) {}

  public onReached(listener: (reached: ReachedChange) => void): void {
    this.#listeners.push(listener);
  }

  public async start(): Promise<void> {
    if (!this.#stopped) {
      return;
    }
    this.#stopped = false;
    const client = this.open();
    try {
      await this.subscribe(client);
    } catch (error) {
      if (!this.isCurrent(client)) {
        return;
      }
      await this.stop();
      throw error;
    }
  }

  public async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#reconnect !== null) {
      clearTimeout(this.#reconnect);
      this.#reconnect = null;
    }
    const client = this.#client;
    const listening = this.#listening;
    this.drop();
    if (listening) {
      await client?.end().catch(() => null);
    }
  }

  private open(): Client {
    const client = new Client({
      connectionString: this.options.connectionString,
      application_name: CHANGE_FEED_APPLICATION_NAME,
      keepAlive: true,
      keepAliveInitialDelayMillis: HEARTBEAT_INTERVAL_MS,
    });
    this.#client = client;
    this.#listening = false;
    client.on("notification", (notification) => {
      if (this.isCurrent(client)) {
        this.receive(notification);
      }
    });
    client.on("error", (error) => {
      this.lose(client, error);
    });
    client.on("end", () => {
      this.lose(client, null);
    });
    return client;
  }

  private async subscribe(client: Client): Promise<void> {
    try {
      await client.connect();
      await client.query(`listen ${SYNC_CHANNEL}`);
    } catch (error) {
      await client.end().catch(() => null);
      throw error;
    }
    if (this.isCurrent(client)) {
      this.#listening = true;
      this.beat(client);
    } else {
      await client.end().catch(() => null);
    }
  }

  private isCurrent(client: Client): boolean {
    return this.#client === client;
  }

  private drop(): void {
    this.#client = null;
    this.#listening = false;
    if (this.#heartbeat !== null) {
      clearInterval(this.#heartbeat);
      this.#heartbeat = null;
    }
  }

  private beat(client: Client): void {
    let waiting = false;
    this.#heartbeat = setInterval(() => {
      if (waiting) {
        this.lose(
          client,
          new Error("the database did not answer a heartbeat in time"),
        );
        return;
      }
      waiting = true;
      client.query("select 1").then(
        () => {
          waiting = false;
        },
        () => {
          waiting = false;
        },
      );
    }, this.options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS);
  }

  private lose(client: Client, error: unknown): void {
    if (!this.isCurrent(client) || !this.#listening) {
      return;
    }
    this.drop();
    void client.end().catch(() => null);
    if (this.#stopped) {
      return;
    }
    this.logger.warn("the change feed lost its database connection", {
      err: error,
    });
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.#stopped || this.#reconnect !== null) {
      return;
    }
    this.#reconnect = setTimeout(() => {
      this.#reconnect = null;
      void this.reconnect();
    }, this.options.reconnectDelayMs ?? RECONNECT_DELAY_MS);
  }

  private async reconnect(): Promise<void> {
    if (this.#stopped || this.#client !== null) {
      return;
    }
    const client = this.open();
    try {
      await this.subscribe(client);
      if (this.isCurrent(client)) {
        await this.catchUp(client);
      }
    } catch (error) {
      if (!this.isCurrent(client)) {
        return;
      }
      this.drop();
      void client.end().catch(() => null);
      this.logger.warn("the change feed could not reconnect", { err: error });
      this.scheduleReconnect();
    }
  }

  private async catchUp(client: Client): Promise<void> {
    const { rows } = await client.query(
      "select org_id, sync_seq from sync_counter",
    );
    for (const row of z.array(counterRowSchema).parse(rows)) {
      this.emit({ organizationId: row.org_id, seq: Number(row.sync_seq) });
    }
  }

  private receive(notification: Notification): void {
    const parsed = syncNotificationSchema.safeParse(
      this.payloadOf(notification),
    );
    if (!parsed.success) {
      this.logger.warn("the change feed ignored an unreadable notification");
      return;
    }
    this.emit(parsed.data);
  }

  private payloadOf(notification: Notification): unknown {
    try {
      return JSON.parse(notification.payload ?? "null");
    } catch {
      return null;
    }
  }

  private emit(reached: ReachedChange): void {
    for (const listener of this.#listeners) {
      listener(reached);
    }
  }
}
