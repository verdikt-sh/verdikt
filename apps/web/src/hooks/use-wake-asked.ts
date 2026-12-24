import { useEffect, useEffectEvent } from "react";

import { onWakeAsked, takeWake } from "~/lib/session-wake";

export type WakeAnswer = "wake" | "wait" | "forget";

type WakeAsked = { answer: WakeAnswer; wake: () => void };

export function useWakeAsked(
  sessionId: string,
  { answer, wake }: WakeAsked,
): void {
  const onWake = useEffectEvent(wake);

  useEffect(() => {
    if (answer === "wait") {
      return undefined;
    }
    const answerIfAsked = (): void => {
      if (takeWake(sessionId) && answer === "wake") {
        onWake();
      }
    };
    answerIfAsked();
    return onWakeAsked(answerIfAsked);
  }, [sessionId, answer]);
}
