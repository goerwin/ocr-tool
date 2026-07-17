import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { Figure } from "../types.ts";

export interface CroppedFigure {
  id: string;
  /** Path to the written crop, relative to the book markdown file. */
  relativePath: string;
}

/** Fraction of the box size added as padding around each crop. */
const PADDING_RATIO = 0.02;

/**
 * Crops each detected figure out of the source page image and writes it to
 * `imagesDir`. Boxes use Gemini's [ymin, xmin, ymax, xmax] scale of 0-1000.
 *
 * Returns a map of figure id -> written crop info. Figures that fail to crop
 * (e.g. degenerate boxes) are skipped and reported via the returned skips list.
 */
export async function cropFigures(
  sourceImagePath: string,
  figures: Figure[],
  imagesDir: string,
  pageNumber: number,
  imagesDirRelativeToMarkdown: string
): Promise<{ crops: CroppedFigure[]; skipped: string[] }> {
  const crops: CroppedFigure[] = [];
  const skipped: string[] = [];
  if (figures.length === 0) return { crops, skipped };

  await fs.mkdir(imagesDir, { recursive: true });

  const image = sharp(sourceImagePath);
  const meta = await image.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) {
    return { crops, skipped: figures.map((f) => f.id) };
  }

  for (const figure of figures) {
    const rect = toPixelRect(figure.box, width, height);
    if (!rect) {
      skipped.push(figure.id);
      continue;
    }

    const outName = `page-${String(pageNumber).padStart(3, "0")}-${sanitize(figure.id)}.png`;
    const outPath = path.join(imagesDir, outName);
    try {
      await sharp(sourceImagePath)
        .extract(rect)
        .png()
        .toFile(outPath);
      crops.push({
        id: figure.id,
        relativePath: path.posix.join(imagesDirRelativeToMarkdown, outName),
      });
    } catch {
      skipped.push(figure.id);
    }
  }

  return { crops, skipped };
}

interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function toPixelRect(
  box: [number, number, number, number],
  imgWidth: number,
  imgHeight: number
): PixelRect | null {
  let [ymin, xmin, ymax, xmax] = box;

  // Normalize order in case the model swapped min/max.
  if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
  if (xmin > xmax) [xmin, xmax] = [xmax, xmin];

  const boxW = xmax - xmin;
  const boxH = ymax - ymin;
  const padX = boxW * PADDING_RATIO;
  const padY = boxH * PADDING_RATIO;

  const left = Math.round(clamp((xmin - padX) / 1000, 0, 1) * imgWidth);
  const top = Math.round(clamp((ymin - padY) / 1000, 0, 1) * imgHeight);
  const right = Math.round(clamp((xmax + padX) / 1000, 0, 1) * imgWidth);
  const bottom = Math.round(clamp((ymax + padY) / 1000, 0, 1) * imgHeight);

  const width = right - left;
  const height = bottom - top;
  if (width < 2 || height < 2) return null;

  return { left, top, width, height };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function sanitize(id: string): string {
  return id.replace(/[^a-z0-9-_]/gi, "-").toLowerCase() || "figure";
}
