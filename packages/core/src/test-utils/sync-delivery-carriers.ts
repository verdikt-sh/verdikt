import type {
  PushAnswer,
  PushBatch,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerCallFailedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";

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

export const REFUSED_AS_INVALID: Carrier = async (batch, deliver) => {
  const answer = await REFUSED(batch, deliver);
  return answer.kind === "pushed"
    ? {
        ...answer,
        results: answer.results.map((result) => ({
          ...result,
          code: "SYNC.INVALID_ARGUMENTS",
        })),
      }
    : answer;
};

export const SERVER_ERROR: Carrier = () =>
  Promise.reject(new ServerCallFailedException("500", "error"));

export function failingOn(...ids: readonly string[]): Carrier {
  return (batch, deliver) =>
    batch.mutations.some(({ args }) => ids.includes(String(args.id)))
      ? SERVER_ERROR(batch, deliver)
      : Promise.resolve(deliver(batch));
}

export function hangingOn(...ids: readonly string[]): Carrier {
  return (batch, deliver) =>
    batch.mutations.some(({ args }) => ids.includes(String(args.id)))
      ? NOTHING_REACHES(batch, deliver)
      : Promise.resolve(deliver(batch));
}
