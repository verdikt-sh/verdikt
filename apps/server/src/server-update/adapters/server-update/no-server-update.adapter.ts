import type { UpdateRefusal } from "~/server-update/domain/server-update.types";

import type { ServerUpdatePort } from "./server-update.port";

export class NoServerUpdateAdapter implements ServerUpdatePort {
  public readonly way = "none";

  public start(): Promise<UpdateRefusal> {
    return Promise.resolve("not-offered");
  }

  public read(): Promise<null> {
    return Promise.resolve(null);
  }
}
