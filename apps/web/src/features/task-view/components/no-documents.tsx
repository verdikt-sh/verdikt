import { FileText } from "lucide-react";

export function NoDocuments() {
  return (
    <div className="rounded-lg border border-dashed px-6 py-10 text-center">
      <FileText
        aria-hidden="true"
        className="mx-auto size-5 text-muted-foreground"
      />
      <p className="mt-2 text-item-title">No documents yet</p>
      <p className="mt-1 text-row-muted">
        Your agents write their plans and reviews to{" "}
        <code className="font-mono text-command">.verdikt/tasks/</code>. They
        show up here.
      </p>
    </div>
  );
}
