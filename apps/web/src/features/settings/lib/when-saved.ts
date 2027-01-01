export async function whenSaved<Saved>(
  saving: Promise<Saved>,
  then: (saved: Saved) => void,
): Promise<void> {
  let saved: Saved;
  try {
    saved = await saving;
  } catch {
    return;
  }
  then(saved);
}
