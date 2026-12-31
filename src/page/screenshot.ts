import { settle } from "./snapshot.ts";

const MARGIN = 16;

/** A picture of the element and a little around it, as far as it is inside the window. */
export async function takeScreenshot(target: Element, overlay: HTMLElement) {
  target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  overlay.toggleAttribute("data-hidden", true);
  try {
    await nextFrame();
    await nextFrame();
    // The pointer has just left for the panel, so a hover effect may still be fading.
    await settle(target);
    const rect = target.getBoundingClientRect();
    const url: unknown = await chrome.runtime.sendMessage("capture");
    if (typeof url !== "string") throw new Error("No picture");
    return await crop(url, rect);
  } finally {
    overlay.removeAttribute("data-hidden");
  }
}

async function crop(url: string, rect: DOMRect): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob());
  // Not devicePixelRatio, which can differ from the picture.
  const scale = bitmap.width / innerWidth;
  const left = Math.max(0, rect.left - MARGIN);
  const top = Math.max(0, rect.top - MARGIN);
  const width = Math.min(innerWidth, rect.right + MARGIN) - left;
  const height = Math.min(innerHeight, rect.bottom + MARGIN) - top;
  if (width <= 0 || height <= 0) throw new Error("Outside the window");
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, -left * scale, -top * scale);
  return canvas;
}

export const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) => {
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No picture"))));
  });

export const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
