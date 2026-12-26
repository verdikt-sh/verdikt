import { Link } from "@tanstack/react-router";

import { SCRIPTS_HELP_HASH } from "~/lib/scripts-help";

export function HowScriptsWork() {
  return (
    <Link
      to="/settings/scripts"
      hash={SCRIPTS_HELP_HASH}
      className="shrink-0 text-row-muted underline-offset-2 hover:text-foreground hover:underline"
    >
      How scripts work
    </Link>
  );
}
