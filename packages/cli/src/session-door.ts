import { type IncomingMessage, request as httpRequest } from "node:http";
import { text } from "node:stream/consumers";

import type { ClientDoor, DoorCall, DoorOutcome } from "@repo/cli/command-door";
import { framesIn } from "@repo/cli/frame-reader";
import type { CommandRequest } from "@repo/host/command/command-frames";

const OK = 200;
const SESSION_ENDED = "This Verdikt session has ended.";

export interface SessionDoorPlace {
  readonly url: string;
  readonly token: string;
}

export class SessionDoor implements ClientDoor {
  public constructor(private readonly place: SessionDoorPlace) {}

  public async call({
    request,
    signal,
    heard,
  }: DoorCall): Promise<DoorOutcome> {
    const response = await this.posted(request, signal);
    if (response === null) {
      return { kind: "closed" };
    }
    if (response.statusCode !== OK) {
      const said = (await text(response).catch(() => "")).trim();
      return { kind: "refused", text: said === "" ? SESSION_ENDED : said };
    }
    try {
      for await (const frame of framesIn(response)) {
        await heard(frame);
        if (frame.kind === "exit") {
          return { kind: "ended" };
        }
      }
    } catch {
      return { kind: "cut" };
    }
    return { kind: "cut" };
  }

  private posted(
    request: CommandRequest,
    signal: AbortSignal,
  ): Promise<IncomingMessage | null> {
    return new Promise((resolve) => {
      const sent = httpRequest(
        `${this.place.url}/command`,
        {
          method: "POST",
          agent: false,
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.place.token}`,
          },
        },
        resolve,
      );
      sent.on("error", () => {
        resolve(null);
      });
      sent.end(JSON.stringify(request));
    });
  }
}
