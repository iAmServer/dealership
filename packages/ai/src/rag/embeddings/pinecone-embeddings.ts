import { Embeddings } from '@langchain/core/embeddings';
import type { Pinecone } from '@pinecone-database/pinecone';

/** Multilingual (English and French match each other, SPEC §46); 1024 dimensions. */
export const DEFAULT_PINECONE_EMBEDDING_MODEL = 'multilingual-e5-large';

/** The most inputs Pinecone embeds in one request for this model. */
const BATCH_SIZE = 96;

type Inference = Pick<Pinecone['inference'], 'embed'>;

/**
 * Embeddings from Pinecone's hosted models, so the knowledge base works with only
 * a Pinecone key (no OpenAI), e.g. when the chat runs on Groq. Documents and
 * questions are embedded as `passage` and `query`, as the e5 models expect.
 */
export class PineconeEmbeddings extends Embeddings {
  constructor(
    private readonly inference: Inference,
    private readonly model = DEFAULT_PINECONE_EMBEDDING_MODEL,
  ) {
    super({});
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE)
      vectors.push(...(await this.embed(texts.slice(start, start + BATCH_SIZE), 'passage')));
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embed([text], 'query');
    return vector!;
  }

  private async embed(inputs: string[], inputType: 'passage' | 'query'): Promise<number[][]> {
    const { data } = await this.inference.embed({
      model: this.model,
      inputs,
      parameters: { inputType, truncate: 'END' },
    });
    return data.map((embedding) => {
      if (!('values' in embedding)) throw new Error(`${this.model} returned a sparse embedding`);
      return embedding.values;
    });
  }
}
