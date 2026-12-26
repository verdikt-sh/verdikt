import { createLazyFileRoute } from "@tanstack/react-router";

import { GeneralContainer } from "~/features/settings/general.container";

export const Route = createLazyFileRoute("/settings/general")({
  component: GeneralContainer,
});
