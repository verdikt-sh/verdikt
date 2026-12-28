const KEY = /^\p{L}[\p{L}\p{M}\p{N}_.-]*$/u;

const NOT_IN_A_VALUE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

export class LabelWriting {
  public isKey(key: string): boolean {
    return KEY.test(key) && key === key.toLowerCase().normalize("NFC");
  }

  public isValue(value: string | null): boolean {
    return (
      value === null ||
      (!NOT_IN_A_VALUE.test(value) && value === value.trim().normalize("NFC"))
    );
  }
}
