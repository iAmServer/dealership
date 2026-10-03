import { Document } from '@langchain/core/documents';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

/** File-based source types. Websites are loaded by the crawler (Stage 3.3). */
export type FileDocumentType = 'PDF' | 'DOCX' | 'TEXT' | 'FAQ' | 'INTERNAL_DOCUMENT';

export interface LoadInput {
  type: FileDocumentType;
  data: Uint8Array;
  fileName: string;
}

export class UnsupportedDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedDocumentError';
  }
}

const text = (data: Uint8Array) => new TextDecoder('utf-8').decode(data);

/** One LangChain Document per PDF page, so chunks can cite their page. */
async function loadPdf(data: Uint8Array): Promise<Document[]> {
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text: pages } = await extractText(pdf, { mergePages: false });
  return pages.map((pageContent, i) => new Document({ pageContent, metadata: { page: i + 1 } }));
}

async function loadDocx(data: Uint8Array): Promise<Document[]> {
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
  return [new Document({ pageContent: value, metadata: {} })];
}

/**
 * FAQs are either JSON (`[{ "question": "…", "answer": "…" }]`) or text with
 * `Q:` / `A:` lines. Each question-and-answer pair stays together as one document.
 */
function loadFaq(content: string): Document[] {
  const trimmed = content.trim();
  const pairs: { question: string; answer: string }[] = trimmed.startsWith('[')
    ? (JSON.parse(trimmed) as { question: string; answer: string }[])
    : [...trimmed.matchAll(/^Q:\s*(.+?)\s*\n\s*A:\s*([\s\S]+?)(?=\n\s*Q:|$)/gim)].map(
        ([, question, answer]) => ({
          question: question!,
          answer: answer!,
        }),
      );
  if (!pairs.length || pairs.some((pair) => !pair.question?.trim() || !pair.answer?.trim())) {
    throw new UnsupportedDocumentError(
      'An FAQ needs question/answer pairs (JSON or "Q:" / "A:" lines)',
    );
  }
  return pairs.map(
    ({ question, answer }, i) =>
      new Document({
        pageContent: `${question.trim()}\n${answer.trim()}`,
        metadata: { faqIndex: i, question: question.trim() },
      }),
  );
}

/** Reads a file into LangChain Documents (SPEC §21: loader → text extraction). */
export async function loadDocument({ type, data }: LoadInput): Promise<Document[]> {
  switch (type) {
    case 'PDF':
      return loadPdf(data);
    case 'DOCX':
      return loadDocx(data);
    case 'FAQ':
      return loadFaq(text(data));
    case 'TEXT':
    case 'INTERNAL_DOCUMENT':
      return [new Document({ pageContent: text(data), metadata: {} })];
  }
}
