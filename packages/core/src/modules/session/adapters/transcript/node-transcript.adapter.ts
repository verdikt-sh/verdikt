import { fileLinesFrom, lastFileLines } from "@repo/core/libs/fs/file-lines";
import type {
  TranscriptEnd,
  TranscriptLine,
  TranscriptPort,
  TranscriptRead,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";

export class NodeTranscriptAdapter implements TranscriptPort {
  public linesFrom({
    file,
    offset,
    maxLines,
  }: TranscriptRead): Promise<readonly TranscriptLine[]> {
    return fileLinesFrom(file, { offset, maxLines });
  }

  public lastLines({
    file,
    maxBytes,
  }: TranscriptEnd): Promise<readonly string[]> {
    return lastFileLines(file, { maxBytes });
  }
}
