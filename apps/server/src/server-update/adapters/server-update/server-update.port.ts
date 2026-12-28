import type {
  UpdateRefusal,
  UpdateRun,
  UpdateWay,
} from "~/server-update/domain/server-update.types";
import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

export const SERVER_UPDATE_PORT = Symbol("SERVER_UPDATE_PORT");

export interface ServerUpdatePort {
  readonly way: UpdateWay;
  start(version: UpdateVersionVO): Promise<UpdateRefusal | null>;
  read(): Promise<UpdateRun | null>;
}
