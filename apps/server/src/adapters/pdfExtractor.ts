import { extname } from 'node:path';
import type { DocumentParserAdapter } from '@aurx/core/adapters';
import { extractText, getDocumentProxy } from 'unpdf';
import { AppError } from '../middleware/errorHandler.js';

const textDecoder = new TextDecoder('utf-8');

/**
 * Extracts plain text from `.md`, `.txt`, `.json`, and `.pdf` documents.
 * Rejects scanned/image-only PDFs with `400 EMPTY_PDF_TEXT`.
 */
export class PdfTextExtractor implements DocumentParserAdapter {
  async parse(filename: string, data: Uint8Array | string): Promise<string> {
    const ext = extname(filename).toLowerCase();

    if (ext === '.pdf') {
      const bytes =
        typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);

      let extractedText = '';
      try {
        const pdf = await getDocumentProxy(bytes);
        const result = await extractText(pdf, { mergePages: true });
        extractedText = Array.isArray(result.text)
          ? result.text.join('\n')
          : (result.text ?? '');
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(400, 'INVALID_PDF', 'Failed to extract text from PDF document.');
      }

      if (extractedText.trim().length === 0) {
        throw new AppError(
          400,
          'EMPTY_PDF_TEXT',
          'No extractable text found in PDF. Scanned/image-only PDFs are not supported.'
        );
      }

      return extractedText;
    }

    const rawText = typeof data === 'string' ? data : textDecoder.decode(data);

    if (ext === '.json') {
      try {
        const parsed = JSON.parse(rawText) as unknown;
        return JSON.stringify(parsed, null, 2);
      } catch {
        throw new AppError(400, 'INVALID_JSON', 'Uploaded JSON file is malformed.');
      }
    }

    return rawText;
  }
}
