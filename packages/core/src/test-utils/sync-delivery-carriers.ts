import type {
  PushAnswer,
  PushBatch,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";

export type Carrier = (
  batch: PushBatch,
  deliver: (batch: PushBatch) => PushAnswer,
) => Promise<PushAnswer>;

export const NOTHING_REACHES: Carrier = () =>
  Promise.reject(new ServerUnreachableException("down"));

export const ANSWER_LOST: Carrier = (batch, deliver) => {
  deliver(batch);
  return Promise.reject(new ServerUnreachableException("the answer was lost"));
};

export function outlivingItsClient(applied: number): {
  carrier: Carrier;
  goOn: () => void;
} {
  const late: (() => void)[] = [];
  return {
    carrier: (batch, deliver) => {
      const { mutations } = batch;
      deliver({ ...batch, mutations: mutations.slice(0, applied) });
      late.push(() => {
        deliver({ ...batch, mutations: mutations.slice(applied) });
      });
      return Promise.reject(new ServerUnreachableException("timed out"));
    },
    goOn: () => {
      for (const deliver of late.splice(0)) deliver();
    },
  };
}

export const REFUSED: Carrier = (batch, deliver) =>
  Promise.resolve(
    deliver({
      ...batch,
      mutations: batch.mutations.map((mutation) => ({
        ...mutation,
        name: "comment.save",
      })),
    }),
  );
