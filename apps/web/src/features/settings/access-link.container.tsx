import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useState } from "react";

import { LinkForm } from "~/features/settings/components/link-form";
import { useOpenJoin } from "~/hooks/use-open-join";
import { parseInviteLink } from "~/lib/invite-link";
import { messageOf } from "~/lib/messages";

export function AccessLinkContainer() {
  const openJoin = useOpenJoin();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const start = (text: string): void => {
    const link = parseInviteLink(text);
    if (link === null) {
      setError(messageOf("ACCESS_LINK.NOT_A_LINK").text);
      return;
    }
    setError(null);
    setPending(true);
    openJoin(link).catch((failure: unknown) => {
      setPending(false);
      setError(messageOf(exceptionCodeOf(failure) ?? "UNEXPECTED").text);
    });
  };

  return <LinkForm pending={pending} error={error} onContinue={start} />;
}
