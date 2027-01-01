import { useEffect, useRef } from "react";

import {
  useLoadsOnHover,
  useWarmTask,
} from "~/api/member-document-keeping.queries";
import { readBoardCard } from "~/features/board/stores/board";

const POINTED_FOR_MS = 150;

export type Warming = {
  onPoint: (taskId: string) => void;
  onLeave: () => void;
};

function hasDocumentsToLoad(taskId: string): boolean {
  const documents = readBoardCard(taskId)?.documents;
  return (
    documents !== undefined && documents.awayBytes > 0 && !documents.isLoading
  );
}

export function useWarmOnPoint({ offline }: { offline: boolean }): Warming {
  const isOn = useLoadsOnHover() && !offline;
  const warmTask = useWarmTask();
  const pointed = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(pointed.current);
    },
    [],
  );
  return {
    onPoint: (taskId) => {
      clearTimeout(pointed.current);
      if (isOn) {
        pointed.current = setTimeout(() => {
          if (hasDocumentsToLoad(taskId)) {
            warmTask(taskId);
          }
        }, POINTED_FOR_MS);
      }
    },
    onLeave: () => {
      clearTimeout(pointed.current);
    },
  };
}
