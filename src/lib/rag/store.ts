import fs from "node:fs";
import path from "node:path";

export interface RagChunk {
  id: string;
  text: string;
  embedding?: number[];
  metadata: Record<string, string | number | boolean>;
}

export interface RagStoreShape {
  dim: number;
  chunks: RagChunk[];
}

const DEFAULT_STORE_PATH = path.join(process.cwd(), ".rag-store.json");

function loadStore(filePath: string): RagStoreShape {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as RagStoreShape;
    if (!Array.isArray(parsed.chunks)) {
      return { dim: 0, chunks: [] };
    }
    return parsed;
  } catch {
    return { dim: 0, chunks: [] };
  }
}

function saveStore(filePath: string, store: RagStoreShape): void {
  fs.writeFileSync(filePath, JSON.stringify(store), "utf8");
}

export class JsonVectorStore {
  private store: RagStoreShape;
  private filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string = DEFAULT_STORE_PATH) {
    this.filePath = filePath;
    this.store = loadStore(filePath);
  }

  size(): number {
    return this.store.chunks.length;
  }

  dim(): number {
    return this.store.dim;
  }

  symbolChunkCount(symbol: string): number {
    return this.store.chunks.filter(
      (c) => c.metadata.symbol === symbol.toUpperCase()
    ).length;
  }

  upsert(
    symbol: string,
    texts: string[],
    embeddings?: number[][],
    baseMeta: Record<string, string | number | boolean> = {}
  ): number {
    if (texts.length === 0) return 0;
    if (embeddings && texts.length !== embeddings.length) {
      throw new Error("texts and embeddings length mismatch");
    }

    if (embeddings && embeddings.length > 0) {
      const dim = embeddings[0].length;
      if (this.store.dim === 0) this.store.dim = dim;
      if (this.store.dim !== dim) {
        throw new Error(
          `Embedding dim mismatch: store=${this.store.dim} got=${dim}`
        );
      }
    }

    const upper = symbol.toUpperCase();
    const newChunks: RagChunk[] = [];

    for (let i = 0; i < texts.length; i++) {
      const id = `${upper}:${Date.now()}:${i}:${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const chunk: RagChunk = {
        id,
        text: texts[i],
        metadata: { ...baseMeta, symbol: upper },
      };
      if (embeddings && i < embeddings.length) {
        chunk.embedding = embeddings[i];
      }
      newChunks.push(chunk);
    }

    this.store.chunks.push(...newChunks);
    this.persist();
    return newChunks.length;
  }

  deleteSymbol(symbol: string): number {
    const upper = symbol.toUpperCase();
    const before = this.store.chunks.length;
    this.store.chunks = this.store.chunks.filter(
      (c) => c.metadata.symbol !== upper
    );
    const removed = before - this.store.chunks.length;
    if (removed > 0) this.persist();
    return removed;
  }

  search(
    queryEmbedding: number[],
    topK: number,
    symbol?: string
  ): { chunk: RagChunk; score: number }[] {
    const upper = symbol?.toUpperCase();
    const candidates = upper
      ? this.store.chunks.filter((c) => c.metadata.symbol === upper)
      : this.store.chunks;

    if (candidates.length === 0) return [];

    const scored = candidates.map((chunk) => ({
      chunk,
      score: chunk.embedding
        ? cosineSim(queryEmbedding, chunk.embedding)
        : 0,
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  searchByText(
    query: string,
    topK: number,
    symbol?: string
  ): { chunk: RagChunk; score: number }[] {
    const upper = symbol?.toUpperCase();
    const candidates = upper
      ? this.store.chunks.filter((c) => c.metadata.symbol === upper)
      : this.store.chunks;

    if (candidates.length === 0) return [];

    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);

    if (terms.length === 0) return [];

    const scored = candidates.map((chunk) => {
      const lower = chunk.text.toLowerCase();
      let matches = 0;
      for (const term of terms) {
        if (lower.includes(term)) matches++;
      }
      return { chunk, score: matches / terms.length };
    });

    scored.sort((a, b) => b.score - a.score);
    const best = scored.filter((s) => s.score > 0);
    return best.slice(0, topK);
  }

  private persist(): void {
    const snapshot = JSON.stringify(this.store);
    this.writeQueue = this.writeQueue.then(
      () =>
        new Promise<void>((resolve, reject) => {
          fs.writeFile(this.filePath, snapshot, "utf8", (err) => {
            if (err) reject(err);
            else resolve();
          });
        })
    );
  }

  async flush(): Promise<void> {
    await this.writeQueue;
  }
}

function cosineSim(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

let _store: JsonVectorStore | null = null;

export function getStore(): JsonVectorStore {
  if (!_store) _store = new JsonVectorStore();
  return _store;
}
