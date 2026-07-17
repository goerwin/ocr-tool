import type { ProcessedPage } from "../types.ts";

export interface AssembleOptions {
  /** Insert `<!-- page N (file) -->` comments at page boundaries. */
  pageMarkers: boolean;
}

/**
 * Joins per-page markdown into a single document.
 *
 * A page break is treated as a paragraph continuation when either the previous
 * page ended mid-paragraph (`continuesOnNext`) or the current page starts
 * mid-paragraph (`continuesFromPrevious`). In that case the two fragments are
 * merged onto the same paragraph (handling hyphenated word breaks); otherwise
 * they are separated by a blank line.
 */
export function assembleMarkdown(
  pages: ProcessedPage[],
  options: AssembleOptions
): string {
  let out = "";

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const body = page.markdown.trim();
    if (!body && !options.pageMarkers) continue;

    const prev = pages[i - 1];
    const isContinuation =
      i > 0 && (prev.continuesOnNext || page.continuesFromPrevious);

    if (i === 0) {
      out = body;
      continue;
    }

    if (isContinuation && body) {
      out = mergeContinuation(out, body);
    } else {
      if (options.pageMarkers) {
        out += `\n\n<!-- page ${page.printedPageNumber ?? page.pageNumber} (${page.sourceFile}) -->`;
      }
      out += body ? `\n\n${body}` : "";
    }
  }

  return out.trim() + "\n";
}

/**
 * Merges a continuing fragment onto the tail of the accumulated text. If the
 * previous text ends with a hyphenated word break, the hyphen is removed and
 * the words are joined; otherwise a single space is inserted.
 */
function mergeContinuation(previous: string, next: string): string {
  const trimmedPrev = previous.replace(/\s+$/, "");
  const trimmedNext = next.replace(/^\s+/, "");

  // Hyphenated word split across pages, e.g. "inter-" + "national".
  if (/[A-Za-zÀ-ÿ]-$/.test(trimmedPrev) && /^[a-zà-ÿ]/.test(trimmedNext)) {
    return trimmedPrev.slice(0, -1) + trimmedNext;
  }

  return `${trimmedPrev} ${trimmedNext}`;
}
