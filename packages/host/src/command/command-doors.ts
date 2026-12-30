import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import type {
  ActorArrival,
  CommandActor,
} from "@repo/core/modules/session/session.service";
import type { AppRequests } from "@repo/host/command/app-calls";
import type { CommandDoor } from "@repo/host/command/command-door";
import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  COMMAND_FOLDER,
  COMMAND_PROTOCOL,
  type CommandFrame,
  readRequest,
} from "@repo/host/command/command-frames";
import type { CommandServer } from "@repo/host/command/command-server";
import type { CommandSpaces } from "@repo/host/command/space-boundary";
import { hostRouter, type HostServices } from "@repo/host/rpc/host.router";
import { CommandSocket } from "@repo/host/transport/command-socket";

export interface CommandDoorsInput {
  readonly services: HostServices;
  readonly app: AppRequests;
  readonly processes: Pick<ProcessService, "snapshot" | "peerOf">;
  readonly logger: LoggerPort;
  readonly dataFolder: string;
  readonly spaces: CommandSpaces;
}

const LAST_WORDS_MS = 500;

export class CommandDoors {
  private readonly stopping = new AbortController();
  private engine: Promise<CommandServer> | null = null;
  private readonly socket: CommandSocket;

  public constructor(private readonly input: CommandDoorsInput) {
    const { processes, logger, dataFolder } = input;
    this.socket = new CommandSocket({
      folder: join(dataFolder, COMMAND_FOLDER),
      server: {
        serve: async (request, door) =>
          (await this.server()).serve(request, door),
      },
      snapshot: () => processes.snapshot(),
      peerOf: (fd) => processes.peerOf(fd),
      hostPid: process.pid,
      logger,
    });
  }

  public listenToSessions(): void {
    const { sessions, commandQuestions } = this.input.services;
    sessions.answerHooksWith({
      commands: {
        run: (actor, arrival) => this.arrived(actor, arrival),
        ended: (actor) => commandQuestions.withdraw(actor),
      },
    });
  }

  public async openToPeople(): Promise<void> {
    try {
      await this.socket.open();
    } catch (error) {
      this.input.logger.error("the command socket could not open", {
        err: error,
      });
    }
  }

  public async close(): Promise<void> {
    this.stopping.abort();
    if (this.engine !== null) {
      await Promise.race([
        this.settled(this.engine),
        setTimeout(LAST_WORDS_MS),
      ]);
    }
    await this.socket.close().catch((error: unknown) => {
      this.input.logger.warn("the command socket could not close", {
        err: error,
      });
    });
  }

  private server(): Promise<CommandServer> {
    this.engine ??= this.load();
    return this.engine;
  }

  private async load(): Promise<CommandServer> {
    const [{ CommandServer: Server }, { runnerOf }] = await Promise.all([
      import("@repo/host/command/command-server"),
      import("@repo/host/command/runners/index"),
    ]);
    const { services, app, logger, spaces } = this.input;
    return new Server({
      router: hostRouter,
      services,
      app,
      runnerOf,
      logger,
      spaces,
      stopping: this.stopping.signal,
    });
  }

  private async settled(engine: Promise<CommandServer>): Promise<void> {
    await (await engine.catch(() => null))?.settled();
  }

  private async arrived(
    actor: CommandActor,
    { text, write, signal, tool }: ActorArrival,
  ): Promise<void> {
    const send = (frame: CommandFrame): void => {
      write(JSON.stringify(frame));
    };
    const request = readRequest(text);
    if (request?.v !== COMMAND_PROTOCOL) {
      send({ kind: "err", text: "Verdikt could not read this command." });
      send({ kind: "exit", code: COMMAND_EXIT.refused });
      return;
    }
    const door: CommandDoor = {
      actor,
      signal,
      tool,
      send,
      ask: () => Promise.resolve(null),
    };
    await (await this.server()).serve({ ...request, tty: false }, door);
  }
}
