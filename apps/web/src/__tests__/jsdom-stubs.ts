export const MEASURED_CELL = { width: 8, height: 17 };

const resizing = new Set<() => void>();

export class NoResizeObserver {
  public observe(): void {}

  public unobserve(): void {}

  public disconnect(): void {}
}

export class ManualResizeObserver {
  public constructor(private readonly onResize: () => void) {}

  public observe(): void {
    resizing.add(this.onResize);
  }

  public unobserve(): void {
    resizing.delete(this.onResize);
  }

  public disconnect(): void {
    resizing.delete(this.onResize);
  }
}

export function resizeObserved(): void {
  for (const onResize of resizing) onResize();
}

export class MeasuringOffscreenCanvas {
  public getContext() {
    return {
      measureText: () => ({
        width: MEASURED_CELL.width,
        fontBoundingBoxAscent: MEASURED_CELL.height,
        fontBoundingBoxDescent: 0,
      }),
    };
  }
}
