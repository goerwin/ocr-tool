import { createScheduler, createWorker, type Scheduler } from 'tesseract.js';
import type { OcrEngine, PageInput, PageTranscription } from '../types.ts';

export interface TesseractEngineOptions {
	/** Tesseract language(s), e.g. "eng" or "eng+spa". */
	lang: string;
	/** Number of parallel workers. */
	workers: number;
}

/**
 * Local, offline OCR via tesseract.js. Text-only: it does not detect figures
 * and infers page-flow heuristically from punctuation.
 */
export class TesseractEngine implements OcrEngine {
	readonly name = 'tesseract';
	readonly supportsFigures = false;
	private readonly lang: string;
	private readonly workerCount: number;
	private scheduler: Scheduler | null = null;
	private initializing: Promise<Scheduler> | null = null;

	constructor(opts: TesseractEngineOptions) {
		this.lang = opts.lang;
		this.workerCount = Math.max(1, opts.workers);
	}

	private async getScheduler(): Promise<Scheduler> {
		if (this.scheduler) return this.scheduler;
		if (!this.initializing) {
			this.initializing = (async () => {
				const scheduler = createScheduler();
				for (let i = 0; i < this.workerCount; i++) {
					const worker = await createWorker(this.lang);
					scheduler.addWorker(worker);
				}
				this.scheduler = scheduler;
				return scheduler;
			})();
		}
		return this.initializing;
	}

	async transcribePage(input: PageInput): Promise<PageTranscription> {
		const scheduler = await this.getScheduler();
		let text: string;
		try {
			const result = await scheduler.addJob('recognize', input.imageBytes);
			text = result.data.text;
		} catch (err) {
			throw new Error(
				`Tesseract transcription failed for page ${input.pageNumber}: ${
					err instanceof Error ? err.message : String(err)
				}`,
			);
		}

		return {
			markdown: toMarkdown(text),
			figures: [],
			continuesFromPrevious: startsMidSentence(text),
			continuesOnNext: endsMidSentence(text),
		};
	}

	async close(): Promise<void> {
		if (this.scheduler) {
			await this.scheduler.terminate();
			this.scheduler = null;
		}
	}
}

/** Turns raw OCR text into lightly-structured Markdown paragraphs. */
function toMarkdown(raw: string): string {
	const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	const blocks = normalized
		.split(/\n{2,}/)
		.map((block) => joinLines(block))
		.filter((block) => block.length > 0);
	return blocks.join('\n\n');
}

/** Joins the visual lines of a paragraph, de-hyphenating word breaks. */
function joinLines(block: string): string {
	const lines = block
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	let out = '';
	for (const line of lines) {
		if (!out) {
			out = line;
		} else if (/[A-Za-zÀ-ÿ]-$/.test(out)) {
			out = out.slice(0, -1) + line;
		} else {
			out = `${out} ${line}`;
		}
	}
	return out.trim();
}

function startsMidSentence(raw: string): boolean {
	const first = raw.trim()[0];
	return first !== undefined && /[a-zà-ÿ]/.test(first);
}

function endsMidSentence(raw: string): boolean {
	const trimmed = raw.trim();
	if (!trimmed) return false;
	const last = trimmed[trimmed.length - 1];
	// Ends mid-sentence if the final character is not terminal punctuation.
	return !/[.!?:;)"'”’\]]/.test(last);
}
