import type { RunToolInput, ToolCall, ToolDetail } from "@repo/sdk";
import { useEffect, useRef, useState } from "react";

import { useRunTool, useStopTool } from "~/api/tool.mutations";
import { useToolCall, useToolCalls } from "~/api/tool.queries";
import {
  givenOf,
  leftEmptyOf,
  typedOf,
  type ToolValues,
} from "~/features/tools/lib/tool-values";
import { notifyFailure } from "~/lib/notify";
import type { FollowedCall } from "~/lib/tool-queries";
import { type ListedTool, toolKeyOf } from "~/lib/tool-ref";

type Shown = { callId: string; typed: ToolValues };

export type ToolRun = {
  typed: ToolValues;
  type: (typed: ToolValues) => void;
  leftEmpty: readonly string[];
  callId: string | null;
  followed: FollowedCall | null;
  failed: boolean;
  running: boolean;
  changedMeanwhile: boolean;
  start: () => void;
  stop: () => void;
  pick: (call: ToolCall) => void;
};

const NOTHING_TYPED: ToolValues = {};

const NONE_LEFT_EMPTY: readonly string[] = [];

const unseen = new Map<string, Shown>();

function isRunning({ status }: Pick<ToolCall, "status">): boolean {
  return status === "waiting" || status === "running";
}

function trustGiven(
  { level, trust, approval: { fingerprint } }: ToolDetail,
  conversationId: string | null,
): Pick<RunToolInput, "shown" | "trusts" | "conversationId"> {
  return {
    shown: { level, fingerprint },
    trusts: trust !== "trusted",
    ...(conversationId !== null && { conversationId }),
  };
}

export function useToolRun(
  listed: ListedTool,
  {
    detail,
    conversationId,
  }: { detail: ToolDetail | null; conversationId: string | null },
): ToolRun {
  const { tool, repoId } = listed;
  const key = toolKeyOf({ repoId, name: tool.name });
  const [shown, setShown] = useState(() => unseen.get(key) ?? null);
  const [typed, setTyped] = useState(() => shown?.typed ?? NOTHING_TYPED);
  const [leftEmpty, setLeftEmpty] = useState(NONE_LEFT_EMPTY);
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState(false);
  const callStarted = useRef<Promise<string | null> | null>(null);
  const calls = useToolCalls(listed);
  const { followed, failed } = useToolCall(shown?.callId ?? null);
  const run = useRunTool();
  const stopCall = useStopTool();

  const live =
    shown === null && !starting
      ? (calls?.find(
          (call) => call.caller.kind === "person" && isRunning(call),
        ) ?? null)
      : null;
  if (live !== null) {
    const left = { callId: live.id, typed: typedOf(tool.inputs, live.given) };
    setShown(left);
    setTyped(left.typed);
    setLeftEmpty(leftEmptyOf(live.given));
  }

  const call = followed?.call ?? null;
  const ended = call !== null && !isRunning(call);
  const callId = shown?.callId ?? null;
  useEffect(() => {
    if (ended && unseen.get(key)?.callId === callId) unseen.delete(key);
  }, [ended, key, callId]);

  const started = async (onScreen: ToolDetail): Promise<string | null> => {
    try {
      const { answer } = await run.mutateAsync({
        repoId,
        name: tool.name,
        given: givenOf(tool.inputs, typed),
        ...trustGiven(onScreen, conversationId),
      });
      setStarting(false);
      if (answer.kind === "changed") {
        setRefused(true);
        return null;
      }
      const next = { callId: answer.callId, typed };
      unseen.set(key, next);
      setShown(next);
      return answer.callId;
    } catch (error) {
      notifyFailure(error, "TOOL.NOT_RUN");
      setStarting(false);
      return null;
    }
  };

  const listedCall = calls?.find(({ id }) => id === callId) ?? null;
  const known = call ?? listedCall;
  const running =
    starting ||
    (callId !== null && !failed && (known === null || isRunning(known)));

  return {
    typed,
    type: setTyped,
    leftEmpty,
    callId,
    followed,
    failed,
    running,
    changedMeanwhile: refused,
    start: () => {
      if (running || detail === null) return;
      setStarting(true);
      setRefused(false);
      callStarted.current = started(detail);
    },
    stop: () => {
      const stopping = starting ? callStarted.current : Promise.resolve(callId);
      void stopping?.then((id) => {
        if (id === null) return;
        stopCall.mutate(id, {
          onError: (error) => {
            notifyFailure(error, "TOOL.NOT_STOPPED");
          },
        });
      });
    },
    pick: (picked) => {
      const next = {
        callId: picked.id,
        typed: typedOf(tool.inputs, picked.given),
      };
      setShown(next);
      setTyped(next.typed);
      setLeftEmpty(leftEmptyOf(picked.given));
      setRefused(false);
    },
  };
}
