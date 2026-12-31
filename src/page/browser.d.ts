/** Not in TypeScript's own types, because only Chromium has it. */
declare class EyeDropper {
  open(): Promise<{ sRGBHex: string }>;
}
