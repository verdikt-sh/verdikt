import { ReadPutBackCommand } from "@repo/core/modules/checkpoint/commands/read-put-back/read-put-back.command";
import { GetPutBackQuery } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query";
import type {
  PutBackInput,
  PutBackRead,
  PutBackSeen,
} from "@repo/sdk/checkpoint";

export function toGetPutBackQuery(input: PutBackInput): GetPutBackQuery {
  return new GetPutBackQuery({ taskId: input.taskId });
}

export function toPutBackRead(putBack: boolean): PutBackRead {
  return { putBack };
}

export function toReadPutBackCommand(input: PutBackInput): ReadPutBackCommand {
  return new ReadPutBackCommand({ taskId: input.taskId });
}

export function toPutBackSeen(_seen: void): PutBackSeen {
  return { seen: true };
}
