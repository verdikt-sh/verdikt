export type ClipboardContent = { text: string; html: string | null };

function written({ text, html }: ClipboardContent): Promise<void> {
  return html === null
    ? navigator.clipboard.writeText(text)
    : navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
}

export async function writeClipboard(
  content: ClipboardContent,
): Promise<boolean> {
  try {
    await written(content);
    return true;
  } catch {
    return false;
  }
}
