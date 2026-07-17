import type { OcrEngine } from '../types.ts';
import { GeminiEngine } from './gemini.ts';
import { TesseractEngine } from './tesseract.ts';

export type EngineName = 'gemini' | 'tesseract';

export const ENGINE_NAMES: EngineName[] = ['gemini', 'tesseract'];

export function isEngineName(value: string): value is EngineName {
	return (ENGINE_NAMES as string[]).includes(value);
}

export interface CreateEngineOptions {
	engine: EngineName;
	/** Used to size the Tesseract worker pool. */
	concurrency: number;
	gemini?: { apiKey: string; model: string };
	tesseract?: { lang: string };
}

/**
 * Builds the requested OCR engine. Keeps the rest of the pipeline
 * engine-agnostic behind the {@link OcrEngine} interface.
 */
export function createEngine(opts: CreateEngineOptions): OcrEngine {
	switch (opts.engine) {
		case 'gemini': {
			if (!opts.gemini) {
				throw new Error('Gemini engine requires an API key and model.');
			}
			return new GeminiEngine({
				apiKey: opts.gemini.apiKey,
				model: opts.gemini.model,
			});
		}
		case 'tesseract':
			return new TesseractEngine({
				lang: opts.tesseract?.lang ?? 'eng',
				workers: opts.concurrency,
			});
	}
}
