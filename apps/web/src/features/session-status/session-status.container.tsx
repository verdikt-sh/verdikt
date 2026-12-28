import { useLocation } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

import { useCommandWriteFeed } from "~/api/command-write.queries";
import { useViewSession } from "~/api/session-status.mutations";
import { useSessionStatusFeed } from "~/api/session-status.queries";
import { useSessionTitleFeed } from "~/api/session-title.queries";
import {
  onSessionOpenedAgain,
  onSessionStatusReplaced,
  readSessionStatusEpoch,
  useSessionStatusActions,
} from "~/hooks/use-session-statuses";
import { useShownSessionId } from "~/hooks/use-shown-flow-conversation";
import { useWindowFocused } from "~/hooks/use-window-focused";

const LANDING = "/";

function isDue(opening: string | null, sessionId: string | null): boolean {
  return sessionId !== null && sessionId === opening;
}

export function SessionStatusContainer() {
  useSessionStatusFeed();
  useSessionTitleFeed();
  useCommandWriteFeed();
  const shown = useShownSessionId();
  const pathname = useLocation({ select: (location) => location.pathname });
  const focused = useWindowFocused();
  const viewed = focused ? shown : null;
  const { view } = useSessionStatusActions();
  const viewSession = useViewSession();

  const lastShown = useRef(shown);
  const place = useRef<{ pathname: string; from: string | null }>({
    pathname,
    from: null,
  });
  const openingDue = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (pathname !== place.current.pathname) {
      place.current = { pathname, from: place.current.pathname };
    }
    if (shown !== lastShown.current) {
      lastShown.current = shown;
      openingDue.current = place.current.from === LANDING ? null : shown;
    }
    view(viewed, isDue(openingDue.current, viewed));
  }, [pathname, shown, viewed, view]);

  const openWhenDue = useEffectEvent((seen: string | null) => {
    if (readSessionStatusEpoch() > 0 && isDue(openingDue.current, seen)) {
      view(seen, true);
    }
  });

  const tellHost = useEffectEvent((seen: string | null) => {
    if (readSessionStatusEpoch() === 0) {
      return;
    }
    const opened = isDue(openingDue.current, seen);
    if (opened) {
      openingDue.current = null;
    }
    viewSession({ sessionId: seen, opened });
  });

  const tellHostAgain = useEffectEvent(() => {
    openWhenDue(viewed);
    tellHost(viewed);
  });

  useLayoutEffect(() => {
    openWhenDue(viewed);
  }, [viewed]);

  useEffect(() => {
    tellHost(viewed);
  }, [viewed]);

  const tellHostOpenedAgain = useEffectEvent((sessionId: string) => {
    if (readSessionStatusEpoch() > 0 && sessionId === viewed) {
      viewSession({ sessionId, opened: true });
    }
  });

  useEffect(() => onSessionStatusReplaced(tellHostAgain), []);

  useEffect(() => onSessionOpenedAgain(tellHostOpenedAgain), []);

  return null;
}
