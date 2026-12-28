import { type FrontmatterField, shownValue } from "@repo/passage/frontmatter";

function FieldValue({ field }: { field: FrontmatterField }) {
  const value = shownValue(field);
  return (
    <dd
      className="min-w-0 truncate font-mono text-code-line text-foreground/85"
      title={value === field.value ? undefined : field.value}
    >
      {value}
    </dd>
  );
}

export function FrontmatterBlock({
  fields,
}: {
  fields: readonly FrontmatterField[];
}) {
  return (
    <dl
      aria-label="Frontmatter"
      className="mb-7 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 rounded-xl border border-dashed px-4 py-2.5 text-source"
    >
      {fields.map((field) => (
        <div key={field.key} className="contents">
          <dt className="text-muted-foreground">{field.key}</dt>
          <FieldValue field={field} />
        </div>
      ))}
    </dl>
  );
}
