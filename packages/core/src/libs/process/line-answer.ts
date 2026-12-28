export interface OutputBytes {
  stream: string;
  bytes: Uint8Array;
}

export interface LineAnswerOptions<Answer> {
  isAnswer: (line: string) => boolean;
  read: (line: string) => Answer | null;
  maxBytes: number;
}

export interface LineAnswer<Answer> {
  take: (piece: OutputBytes) => void;
  settled: Promise<Answer | null>;
}

export function lineAnswer<Answer>({
  isAnswer,
  read,
  maxBytes,
}: LineAnswerOptions<Answer>): LineAnswer<Answer> {
  const decoder = new TextDecoder();
  const settled = Promise.withResolvers<Answer | null>();
  let bytes = 0;
  let pending = "";
  return {
    settled: settled.promise,
    take: (piece) => {
      if (piece.stream !== "out") {
        return;
      }
      bytes += piece.bytes.length;
      if (bytes > maxBytes) {
        settled.resolve(null);
        return;
      }
      const lines =
        `${pending}${decoder.decode(piece.bytes, { stream: true })}`.split(
          "\n",
        );
      pending = lines.pop() ?? "";
      const answer = lines.find(isAnswer);
      if (answer !== undefined) {
        settled.resolve(read(answer));
      }
    },
  };
}
