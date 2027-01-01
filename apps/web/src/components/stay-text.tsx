import { UploadingSpinner } from "~/components/uploading-spinner";
import type { DocumentStay } from "~/lib/document-stay";

export function StayText({ stay }: { stay: DocumentStay }) {
  return (
    <>
      {stay.state === "loading" && (
        <UploadingSpinner className="mr-1 inline-block size-3 align-[-2px]" />
      )}
      {stay.text}
    </>
  );
}
