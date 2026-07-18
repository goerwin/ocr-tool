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

/** What an OCR engine returns for a single page image. */
export interface PageTranscription {
	/**
	 * Markdown for the page. Figures are represented inline with the token
	 * `{{FIGURE:<id>}}` on its own line so we can substitute cropped images.
	 */
	markdown: string;
	/** Figures detected on the page (empty when none are present). */
	figures: Figure[];
	/** True if the first paragraph continues a paragraph from the previous page. */
	continuesFromPrevious: boolean;
	/** True if the last paragraph is cut off and continues on the next page. */
	continuesOnNext: boolean;
	/** The printed page number, if one is visible. */
	printedPageNumber?: number;
}

/** Input handed to an OCR engine for one page. */
export interface PageInput {
	imageBytes: Buffer;
	mimeType: string;
	/** 1-based sequential index across all inputs, for context/logging. */
	pageNumber: number;
}

/** A pluggable OCR/vision backend. */
export interface OcrEngine {
	readonly name: string;
	/** Whether this engine can detect and crop figures. */
	readonly supportsFigures: boolean;
	transcribePage(input: PageInput): Promise<PageTranscription>;
	/** Release any long-lived resources held by the engine. */
	close?(): Promise<void>;
}

/**
 * A single page image on disk, ready to be OCR'd. Produced by normalizing all
 * CLI inputs (image files and folders of images) into one ordered sequence.
 */
export interface PageSource {
	/** 1-based sequential index across all inputs. */
	index: number;
	/** Path to the page image on disk. */
	imagePath: string;
	mimeType: string;
	type: 'image';
	/** Human-readable origin, e.g. "page3.jpg". */
	origin: string;
}
