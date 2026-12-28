import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

type WritingWaitProps = {
  heading: string;
  onAsIs: () => void;
};

export function WritingWait({ heading, onAsIs }: WritingWaitProps) {
  return (
    <section aria-label={heading} className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-section-title">{heading}</p>
        <Badge variant="generated">written by an agent</Badge>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-brand pl-3">
        <p
          role="status"
          className="animate-pulse text-note-muted motion-reduce:animate-none"
        >
          An agent is writing…
        </p>
        <Button variant="brand-link" size="inline" onClick={onAsIs}>
          Send as is
        </Button>
      </div>
    </section>
  );
}
