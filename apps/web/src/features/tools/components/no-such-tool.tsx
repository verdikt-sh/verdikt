import { Link } from "@tanstack/react-router";

import { ErrorLine } from "~/components/error-line";
import { MESSAGES } from "~/lib/messages";

export function NoSuchTool({ failed }: { failed: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-3">
      <ErrorLine
        id="tool-error"
        text={MESSAGES[failed ? "TOOLS.NOT_LOADED" : "TOOL.NOT_FOUND"].text}
      />
      <Link
        to="/flows/tools"
        className="text-note-muted underline underline-offset-4 hover:text-foreground"
      >
        Back to the tools
      </Link>
    </div>
  );
}
