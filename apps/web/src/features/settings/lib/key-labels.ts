type LabelledKeyboard = {
  getLayoutMap(): Promise<{ get(code: string): string | undefined }>;
};

export type KeyLabels = (code: string) => string | null;

export const NO_KEY_LABELS: KeyLabels = () => null;

function isLabelledKeyboard(value: unknown): value is LabelledKeyboard {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "getLayoutMap") === "function"
  );
}

export async function readKeyLabels(): Promise<KeyLabels> {
  const keyboard: unknown = Reflect.get(navigator, "keyboard");
  if (!isLabelledKeyboard(keyboard)) {
    return NO_KEY_LABELS;
  }
  try {
    const labels = await keyboard.getLayoutMap();
    return (code) => labels.get(code) ?? null;
  } catch {
    return NO_KEY_LABELS;
  }
}
