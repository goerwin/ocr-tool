/**
 * A figure/image detected on a page.
 *
 * `box` uses Gemini's convention: normalized integer coordinates in the
 * range 0-1000, ordered [ymin, xmin, ymax, xmax], relative to the image.
 */
export interface Figure {
  /** Placeholder id referenced from the markdown, e.g. "fig-1". */
  id: string;
  /** Bounding box as [ymin, xmin, ymax, xmax], each 0-1000. */
  box: [number, number, number, number];
  /** Optional caption text printed near the figure. */
  caption?: string;
}

/** What a vision provider returns for a single page image. */
export interface PageTranscription {
  /**
   * Markdown for the page. Figures are represented inline with the token
   * `{{FIGURE:<id>}}` on its own line so we can substitute cropped images.
   */
  markdown: string;
  /** Figures detected on the page. */
  figures: Figure[];
  /** True if the first paragraph continues a paragraph from the previous page. */
  continuesFromPrevious: boolean;
  /** True if the last paragraph is cut off and continues on the next page. */
  continuesOnNext: boolean;
  /** The printed page number, if one is visible. */
  printedPageNumber?: number;
}

/** Input handed to a vision provider for one page. */
export interface PageInput {
  imageBytes: Buffer;
  mimeType: string;
  /** 1-based sequential index (by filename order), for context/logging. */
  pageNumber: number;
}

/** A pluggable OCR/vision backend. */
export interface VisionProvider {
  readonly name: string;
  transcribePage(input: PageInput): Promise<PageTranscription>;
}

/** A page after transcription, tied back to its source file. */
export interface ProcessedPage extends PageTranscription {
  pageNumber: number;
  sourceFile: string;
}
