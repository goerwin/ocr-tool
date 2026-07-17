import { promises as fs } from "node:fs";
import path from "node:path";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

export interface PageImage {
  path: string;
  fileName: string;
  mimeType: string;
}

/**
 * Lists supported page images in a directory, sorted by filename using a
 * natural (numeric-aware) order so `2.jpg` comes before `10.jpg`.
 */
export async function loadImages(dir: string): Promise<PageImage[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    throw new Error(`Photos directory not found: ${dir}`);
  }

  const images = entries
    .filter((name) => MIME_BY_EXT[path.extname(name).toLowerCase()])
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .map((fileName) => ({
      path: path.join(dir, fileName),
      fileName,
      mimeType: MIME_BY_EXT[path.extname(fileName).toLowerCase()],
    }));

  if (images.length === 0) {
    throw new Error(
      `No supported images (${Object.keys(MIME_BY_EXT).join(", ")}) found in: ${dir}`
    );
  }

  return images;
}
