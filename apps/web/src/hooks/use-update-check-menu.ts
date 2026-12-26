import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useCheckReleasesNow } from "~/api/release.queries";
import { onUpdateCheck } from "~/lib/host";

export function useUpdateCheckMenu(): void {
  const navigate = useNavigate();
  const { mutate } = useCheckReleasesNow();
  const receive = useEffectEvent(() => {
    void navigate({ to: "/settings/general" });
    mutate();
  });
  useEffect(
    () =>
      onUpdateCheck(() => {
        receive();
      }),
    [],
  );
}
