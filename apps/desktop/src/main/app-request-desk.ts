import type { AppAnswer, AppRequest } from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import type { AppLink } from "@repo/sdk/electron-bridge";

import type { HostSupervisor } from "./host-supervisor.js";
import type { QuitBroker } from "./quit-broker.js";
import type { UpdateBroker } from "./update-broker.js";

export type AppRequestDeskOptions = {
  logger: Pick<Logger, "error">;
  updates: Pick<UpdateBroker, "blockedBy" | "prepareInstall">;
  quits: Pick<QuitBroker, "agree">;
  move(): Promise<void>;
  reveal(): void;
  offer(link: AppLink): void;
  quit(): void;
};

export class AppRequestDesk {
  public constructor(private readonly options: AppRequestDeskOptions) {}

  public listen(
    host: Pick<HostSupervisor, "onAppRequest" | "appAnswered">,
  ): void {
    host.onAppRequest(({ requestId, request }) => {
      this.serve(request, (answer) => {
        host.appAnswered(requestId, answer);
      }).catch((error: unknown) => {
        this.options.logger.error("could not do what a command asked the app", {
          request: request.kind,
          err: error,
        });
        host.appAnswered(requestId, "failed");
      });
    });
  }

  public async serve(
    request: AppRequest,
    answer: (answer: AppAnswer) => void,
  ): Promise<void> {
    const { updates, quits } = this.options;
    if (request.kind === "show") {
      if (request.link !== null) {
        this.options.offer(request.link);
      }
      this.options.reveal();
      answer("done");
      return;
    }
    if (request.kind === "quit") {
      answer("done");
      quits.agree();
      this.options.quit();
      return;
    }
    if (request.kind === "move") {
      if ((await updates.blockedBy()) !== "outside-applications") {
        answer("not-needed");
        return;
      }
      answer("done");
      quits.agree();
      await this.options.move();
      return;
    }
    const prepared = await updates.prepareInstall(request.version);
    answer(prepared);
    if (prepared === "done") {
      quits.agree();
      this.options.quit();
    }
  }
}
