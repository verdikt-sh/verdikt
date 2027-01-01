export type SetAsideOutcome = "changed" | "set-aside" | { stuck: unknown };

export interface LeavingFiles {
  setAside: () => Promise<SetAsideOutcome>;
  putBack: () => Promise<void>;
  drop: () => Promise<void>;
}

interface LeaveOptions<Refusal> {
  confirm: () => Promise<Refusal | null>;
  stuck: (error: unknown) => void;
}

export async function leaveOnceConfirmed<Refusal>(
  files: LeavingFiles,
  { confirm, stuck }: LeaveOptions<Refusal>,
): Promise<Refusal | "cannot-set-aside" | "changed" | null> {
  const aside = await files.setAside();
  if (aside === "changed") {
    return aside;
  }
  if (aside !== "set-aside") {
    stuck(aside.stuck);
    return "cannot-set-aside";
  }
  let isConfirmed = false;
  try {
    const refusal = await confirm();
    isConfirmed = refusal === null;
    if (refusal !== null) {
      return refusal;
    }
  } finally {
    if (!isConfirmed) {
      await files.putBack();
    }
  }
  await files.drop();
  return null;
}
