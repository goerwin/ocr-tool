import { promises as fs } from "node:fs";
import path from "node:path";
import type { ProcessedPage, VisionProvider } from "../types.ts";
import { assembleMarkdown } from "./assemble.ts";
import { cropFigures } from "./cropFigures.ts";
import { loadImages } from "./loadImages.ts";

export interface ProcessBookOptions {
  photosDir: string;
  outputDir: string;
  provider: VisionProvider;
  /** Number of pages transcribed concurrently. Keep low for free-tier limits. */
  concurrency: number;
  pageMarkers: boolean;
  onProgress?: (done: number, total: number, fileName: string) => void;
}

export interface ProcessBookResult {
  markdownPath: string;
  pageCount: number;
  figureCount: number;
  skippedFigures: number;
}

const IMAGES_SUBDIR = "images";
const BOOK_FILENAME = "book.md";

export async function processBook(
  options: ProcessBookOptions
): Promise<ProcessBookResult> {
  const { photosDir, outputDir, provider } = options;
  const images = await loadImages(photosDir);
  const imagesDir = path.join(outputDir, IMAGES_SUBDIR);

  await fs.mkdir(outputDir, { recursive: true });

  const pages: ProcessedPage[] = new Array(images.length);
  let done = 0;
  let figureCount = 0;
  let skippedFigures = 0;

  await mapWithConcurrency(
    images,
    options.concurrency,
    async (image, index) => {
      const pageNumber = index + 1;
      const imageBytes = await fs.readFile(image.path);

      const transcription = await provider.transcribePage({
        imageBytes,
        mimeType: image.mimeType,
        pageNumber,
      });

      const { crops, skipped } = await cropFigures(
        image.path,
        transcription.figures,
        imagesDir,
        pageNumber,
        IMAGES_SUBDIR
      );
      figureCount += crops.length;
      skippedFigures += skipped.length;

      const markdown = substituteFigures(
        transcription.markdown,
        transcription.figures,
        crops
      );

      pages[index] = {
        ...transcription,
        markdown,
        pageNumber,
        sourceFile: image.fileName,
      };

      done += 1;
      options.onProgress?.(done, images.length, image.fileName);
    }
  );

  const markdown = assembleMarkdown(pages, {
    pageMarkers: options.pageMarkers,
  });
  const markdownPath = path.join(outputDir, BOOK_FILENAME);
  await fs.writeFile(markdownPath, markdown, "utf8");

  return {
    markdownPath,
    pageCount: images.length,
    figureCount,
    skippedFigures,
  };
}

/**
 * Replaces `{{FIGURE:<id>}}` placeholders with Markdown image references to the
 * cropped files. If a figure could not be cropped, the placeholder is replaced
 * with an italic note so the reading flow is not broken.
 */
function substituteFigures(
  markdown: string,
  figures: { id: string; caption?: string }[],
  crops: { id: string; relativePath: string }[]
): string {
  const cropById = new Map(crops.map((c) => [c.id, c.relativePath]));
  const captionById = new Map(figures.map((f) => [f.id, f.caption ?? ""]));

  let result = markdown.replace(
    /\{\{FIGURE:([^}]+)\}\}/g,
    (_match, rawId: string) => {
      const id = rawId.trim();
      const relativePath = cropById.get(id);
      const caption = captionById.get(id) ?? "";
      if (relativePath) {
        return `![${escapeAlt(caption || id)}](${relativePath})`;
      }
      return `*[figure ${id} could not be extracted]*`;
    }
  );

  // Any figure the model listed but never referenced inline: append at the end.
  for (const crop of crops) {
    const token = `](${crop.relativePath})`;
    if (!result.includes(token)) {
      const caption = captionById.get(crop.id) ?? "";
      result += `\n\n![${escapeAlt(caption || crop.id)}](${crop.relativePath})`;
    }
  }

  return result;
}

function escapeAlt(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/[[\]]/g, "").trim();
}

/** Runs `fn` over items with a bounded number of concurrent executions. */
async function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>
): Promise<void> {
  const limit = Math.max(1, concurrency);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      await fn(items[index], index);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
}
