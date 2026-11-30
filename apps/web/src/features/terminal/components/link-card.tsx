import { TriangleAlert } from "lucide-react";

import { Card } from "~/components/ui/card";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import type { HoveredLink } from "~/features/terminal/lib/xterm-links";
import { cn } from "~/lib/cn";

type LinkCardProps = {
  link: HoveredLink | undefined;
  action: string | undefined;
};

const ROWS_THE_CARD_NEEDS_ABOVE = 5;

export function LinkCard({ link, action }: LinkCardProps) {
  if (link === undefined) {
    return null;
  }
  const { place } = link;
  const below = place.top < place.height * ROWS_THE_CARD_NEEDS_ABOVE;
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 top-(--row-top) z-10 flex h-(--row-height)",
        below ? "flex-col" : "flex-col-reverse",
      )}
      style={{
        "--row-top": `${place.top}px`,
        "--row-height": `${place.height}px`,
        "--link-left": `${place.left}px`,
      }}
    >
      <div className="h-full shrink-0" />
      <div
        role="tooltip"
        className={cn("flex shrink-0", below ? "pt-1" : "pb-1")}
      >
        <div className="w-(--link-left)" />
        <div className="max-w-[calc(100%-1.5rem)] shrink-0">
          <Card size="list">
            <div className="flex max-w-140 flex-col gap-1 px-2.5 py-2">
              {link.kind === "web" ? (
                <WebLinkLines link={link} />
              ) : (
                <p className="font-mono text-command wrap-break-word">
                  {link.written}
                </p>
              )}
              {action === undefined ? null : (
                <p className="flex items-center gap-1.5 text-note-muted">
                  <KbdGroup>
                    <Kbd>{link.opensWith}</Kbd>
                    <Kbd>click</Kbd>
                  </KbdGroup>
                  {action}
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function WebLinkLines({
  link,
}: {
  link: Extract<HoveredLink, { kind: "web" }>;
}) {
  return (
    <>
      <p className="font-mono text-command wrap-break-word">
        <span className="text-muted-foreground">{link.scheme}</span>
        <span className={cn("font-medium", link.lookalike && "text-warning")}>
          {link.host}
        </span>
        <span className="text-muted-foreground">{link.rest}</span>
      </p>
      {link.lookalike ? (
        <p className="flex items-start gap-1.5 text-command text-warning">
          <TriangleAlert aria-hidden className="mt-0.5 size-3 shrink-0" />
          This is the domain&apos;s real name: it is written with letters of
          another alphabet.
        </p>
      ) : null}
    </>
  );
}
