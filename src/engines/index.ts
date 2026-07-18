import type { OcrEngine } from '../types.ts';
import { GeminiEngine } from './gemini.ts';
import { OpenAiCompatibleEngine } from './openaiCompatible.ts';

export type EngineName = 'gemini' | 'openai';

export const ENGINE_NAMES: EngineName[] = ['gemini', 'openai'];

export function isEngineName(value: string): value is EngineName {
	return (ENGINE_NAMES as string[]).includes(value);
}

export interface CreateEngineOptions {
	engine: EngineName;
	gemini?: { apiKey: string; model: string };
	openai?: { apiKey?: string; baseUrl: string; model: string };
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
		case 'openai': {
			if (!opts.openai) {
				throw new Error('The openai engine requires a base URL and model.');
			}
			return new OpenAiCompatibleEngine({
				apiKey: opts.openai.apiKey,
				baseUrl: opts.openai.baseUrl,
				model: opts.openai.model,
			});
		}
	}
}
