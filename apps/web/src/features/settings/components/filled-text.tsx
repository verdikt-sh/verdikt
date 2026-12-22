import { Card } from "~/components/ui/card";

const FIELD = /(\{[^{}\n]+\})/u;

type FilledTextProps = {
  label: string;
  text: string;
  fields?: boolean;
};

export function FilledText({ label, text, fields = true }: FilledTextProps) {
  const runs = fields ? text.split(FIELD) : [text];
  return (
    <Card tone="code" size="snippet">
      <pre
        role="region"
        aria-label={label}
        tabIndex={0}
        className="max-h-96 overflow-auto px-3 py-2.5 font-mono text-command whitespace-pre-wrap text-code-foreground"
      >
        {runs.map((run, index) =>
          index % 2 === 1 ? (
            <mark
              key={index}
              className="rounded-sm bg-foreground/8 text-inherit"
            >
              {run}
            </mark>
          ) : (
            run
          ),
        )}
      </pre>
    </Card>
  );
}
