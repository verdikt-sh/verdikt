import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { oneLine, table } from "@repo/host/command/command-text";
import { objectNamed } from "@repo/host/command/object-names";
import { runsLine, VariantNames } from "@repo/host/command/variant-names";
import { variantGone } from "@repo/host/command/variant-text";

type StepRead = NonNullable<OutputAt<"variant.step">>;
type VariantRead = StepRead["variants"][number];
type Artifact = StepRead["documents"][number];

const CHANGES = { A: "added", M: "changed", D: "deleted" } as const;

const NOT_KEPT =
  "Verdikt kept no copy of the code from before this step, so its changed files are not known.";

function artifactTable(artifacts: readonly Artifact[]): string {
  return table(artifacts, {
    none: "",
    columns: [
      { head: "artifact", cell: ({ name }) => name },
      { head: "bytes", cell: ({ bytes }) => bytes },
      { head: "path", cell: ({ path }) => path },
    ],
  });
}

function variantText(
  { files, artifacts, added, removed }: VariantRead,
  title: string,
): string {
  return [
    `${oneLine(title)}${files.length === 0 ? "" : `, +${String(added)} -${String(removed)}`}:`,
    table(files, {
      none: "It changed no file.",
      columns: [
        { head: "file", cell: ({ path }) => path },
        { head: "change", cell: ({ change }) => CHANGES[change] },
        { head: "added", cell: (file) => file.added },
        { head: "removed", cell: (file) => file.removed },
      ],
    }),
    ...(artifacts.length === 0 ? [] : [artifactTable(artifacts)]),
  ].join("\n");
}

export class VariantChangesRunner implements CommandRunner<"variant changes"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"variant changes">): Promise<CommandPlan> {
    const { task, step } = await new VariantNames(at).step(words.step, shared);
    const { labels } = step;
    const read = await at.host.variant.step({ taskId: task.id, step: step.id });
    if (read === null) {
      throw variantGone(task.id);
    }
    const only =
      options.variant === null
        ? null
        : objectNamed(options.variant, {
            kind: "variant",
            list: runsLine(task.id),
            objects: [...labels].map(([slug, title]) => ({ id: slug, title })),
          }).id;
    const variants = read.variants.filter(
      ({ slug }) => only === null || slug === only,
    );
    if (variants.length === 0) {
      throw variantGone(task.id);
    }
    const documents = only === null ? read.documents : [];
    return show(
      { ...read, variants, documents },
      [
        ...(read.fromStart ? [] : [NOT_KEPT]),
        ...variants.map((variant) =>
          variantText(
            variant,
            `${step.title}/${labels.get(variant.slug) ?? variant.slug}`,
          ),
        ),
        ...(documents.length === 0
          ? []
          : [`Of the whole step:\n${artifactTable(documents)}`]),
      ].join("\n\n"),
    );
  }
}
