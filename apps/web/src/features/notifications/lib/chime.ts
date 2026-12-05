const NOTES = [
  { frequency: 880, startS: 0 },
  { frequency: 1318.5, startS: 0.09 },
] as const;

const NOTE_S = 0.32;

const PEAK_GAIN = 0.08;

let context: AudioContext | null = null;

export function playChime(): void {
  if (typeof AudioContext === "undefined") return;
  context ??= new AudioContext();
  const now = context.currentTime;
  for (const note of NOTES) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = now + note.startS;
    oscillator.type = "sine";
    oscillator.frequency.value = note.frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(PEAK_GAIN, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_S);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + NOTE_S);
  }
}
