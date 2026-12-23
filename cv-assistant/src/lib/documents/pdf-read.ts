import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { LIMITS } from "./types";

// Reads back the finished PDF. What an application system will see is the PDF, not the page that produced it.

export type PdfLine = { text: string; x: number; y: number; right: number; size: number };
export type PdfPage = { width: number; height: number; text: string; lines: PdfLine[] };
export type PdfContents = { pageCount: number; pages: PdfPage[] };
export type PageImage = { png: Buffer; width: number; height: number; /** Red, green, blue and alpha for each pixel, when asked for. */ pixels?: Uint8ClampedArray };

const open = (bytes: Uint8Array) => getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });

type TextItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };

export async function readPdf(bytes: Uint8Array): Promise<PdfContents> {
  const task = open(bytes);
  const pdf = await task.promise;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const lines: PdfLine[] = [];
      let text = "";
      let line: PdfLine | null = null;
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const item = raw as TextItem;
        if (item.str) {
          const x = item.transform[4];
          const y = view.height - item.transform[5];
          // The library misses a new line when small text follows very large text, and would run the two words together.
          if (line && item.transform[1] === 0 && y - line.y > item.height * 0.6 && !/\s$/.test(text)) { text += "\n"; line = null; }
          text += item.str;
          if (item.str.trim()) {
            if (line && Math.abs(line.y - y) < 1.5 && x >= line.right - 2 && x - line.right < 14) { line.text += item.str; line.right = x + item.width; line.size = Math.max(line.size, item.height); } else { line = { text: item.str, x, y, right: x + item.width, size: item.height }; lines.push(line); }
          } else if (line && !item.hasEOL) line.text += " ";
        }
        if (item.hasEOL) { text += "\n"; line = null; }
      }
      pages.push({ width: view.width, height: view.height, text, lines });
      page.cleanup();
    }
    return { pageCount: pdf.numPages, pages };
  } finally {
    await task.destroy();
  }
}

/** Turns the finished pages into images, about 1,240 pixels wide. Give a page number to draw only that one. */
export async function pdfToImages(bytes: Uint8Array, only?: number, keepPixels = false): Promise<PageImage[]> {
  const task = open(bytes);
  const pdf = await task.promise;
  try {
    const images: PageImage[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, LIMITS.pages); n += 1) {
      if (only && n !== only) continue;
      const page = await pdf.getPage(n);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1240 / natural.width });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context as never, viewport, canvas: canvas as never } as never).promise;
      const png = Buffer.from(await canvas.encode("png"));
      if (png.length > LIMITS.pngBytes) throw new Error("A page image is too large");
      images.push({ png, width: canvas.width, height: canvas.height, ...(keepPixels ? { pixels: context.getImageData(0, 0, canvas.width, canvas.height).data } : {}) });
      page.cleanup();
    }
    return images;
  } finally {
    await task.destroy();
  }
}
