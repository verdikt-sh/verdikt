import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import type { DocumentOnScreen } from "~/features/command-menu/components/command-menu";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useShortcut } from "~/hooks/use-shortcut";
import { useOnMemberDocuments, useOwnTaskId } from "~/hooks/use-task-on-screen";
import { typingReady } from "~/lib/host";
import { archivedQuery } from "~/lib/host-queries";
import { whenIdle } from "~/lib/when-idle";

type CommandMenuModule = Awaited<ReturnType<typeof loadCommandMenu>>;

function useDocumentOnScreen(): DocumentOnScreen | null {
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const path = useSearch({
    strict: false,
    select: (search) => search.doc ?? null,
  });
  const ofMember = useOnMemberDocuments();
  return taskId === null || path === null || ofMember === null
    ? null
    : { taskId, path, ofMember };
}

export function CommandMenuContainer() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [openings, setOpenings] = useState(0);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [menu, setMenu] = useState<CommandMenuModule | null>(null);
  const [searched, setSearched] = useState(false);
  const space = useShownSpace();
  const archived = useQuery({
    ...archivedQuery(space.current),
    enabled: searched && !space.isPending,
  });
  const onScreenTaskId = useOwnTaskId();
  const onScreenSessionId = useParams({
    strict: false,
    select: (params) => params.sessionId ?? null,
  });
  const documentOnScreen = useDocumentOnScreen();

  useShortcut("command-menu", () => {
    if (open) {
      setOpen(false);
      return;
    }
    const focused = document.activeElement;
    flushSync(() => {
      setOpener(focused instanceof HTMLElement ? focused : null);
      setOpenings((count) => count + 1);
      setOpen(true);
    });
    if (menu === null) {
      void loadCommandMenu()
        .then(setMenu)
        .catch(() => null);
    }
  });

  useEffect(() => (open ? typingReady : undefined), [open]);

  useEffect(() => {
    const preparing = { live: true, stop: () => {} };
    const cancel = whenIdle(() => {
      void loadCommandMenu()
        .then((loaded) => {
          if (preparing.live) {
            setMenu(loaded);
            preparing.stop = loaded.keepMenuPrepared(queryClient);
          }
        })
        .catch(() => null);
    });
    return () => {
      preparing.live = false;
      cancel();
      preparing.stop();
    };
  }, [queryClient]);

  if (openings === 0 || menu === null) {
    return null;
  }
  return (
    <menu.CommandMenu
      key={openings}
      open={open}
      opener={opener}
      onOpenChange={setOpen}
      router={router}
      onScreen={
        onScreenTaskId === null
          ? null
          : { taskId: onScreenTaskId, sessionId: onScreenSessionId }
      }
      documentOnScreen={documentOnScreen}
      archived={archived.data ?? null}
      onSearch={() => {
        setSearched(true);
      }}
      onFieldFocus={typingReady}
    />
  );
}

function loadCommandMenu() {
  return import("~/features/command-menu/components/command-menu");
}
