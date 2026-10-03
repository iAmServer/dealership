import { Embeddings } from '@langchain/core/embeddings';

const DIMENSIONS = 512;

/** Common English and French words that would otherwise dominate lexical matching. */
const STOPWORDS = new Set(
  (
    'the is are a an and or of to in on at for from by with it its be was this that what when where how do does our your you we ' +
    'le la les un une des du de et ou est sont a au aux en dans sur pour par avec ce cette que qui quand ou comment nous vous votre notre'
  ).split(' '),
);

function tokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function hash(token: string): number {
  let value = 2166136261;
  for (let i = 0; i < token.length; i++) value = Math.imul(value ^ token.charCodeAt(i), 16777619);
  return value >>> 0;
}

/**
 * Deterministic, offline embeddings from hashed word counts. Lexical only (no
 * meaning, no cross-language matching), so they stand in for OpenAI in tests and
 * in local development without an API key. Never use them in production.
 */
export class HashingEmbeddings extends Embeddings {
  constructor() {
    super({});
  }

  embed(text: string): number[] {
    const vector = new Array<number>(DIMENSIONS).fill(0);
    for (const token of tokens(text)) vector[hash(token) % DIMENSIONS]! += 1;
    const norm = Math.hypot(...vector) || 1;
    return vector.map((value) => value / norm);
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embed(text));
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.embed(text);
  }
}
