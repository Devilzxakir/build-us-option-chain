import { GoogleGenAI } from "@google/genai";

let _client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error(
      "GEMINI_API_KEY is not set. Add it to your .env.local file."
    );
  }
  if (!_client) _client = new GoogleGenAI({ apiKey: key });
  return _client;
}

function parseRetryAfter(err: any): number | null {
  const msg = String(err?.message || "");
  const m1 = msg.match(/retry in (\d+(?:\.\d+)?)s/i);
  if (m1) return Math.ceil(parseFloat(m1[1]) * 1000);
  const details = err?.details;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (d?.["@type"]?.includes("RetryInfo") && d.retryDelay) {
        const s = String(d.retryDelay);
        const m2 = s.match(/(\d+(?:\.\d+)?)/);
        if (m2) return Math.ceil(parseFloat(m2[1]) * 1000);
      }
    }
  }
  return null;
}

async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 5,
  baseDelayMs = 800
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.code;
      const transient =
        status === 503 ||
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 504 ||
        /UNAVAILABLE|overloaded|rate|quota|try again/i.test(
          String(err?.message || "")
        );
      if (!transient || i === attempts - 1) break;
      const retryAfter = parseRetryAfter(err);
      const delay =
        retryAfter ?? baseDelayMs * Math.pow(2, i) + Math.random() * 250;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  return withRetry(async () => {
    const ai = getClient();
    const res = await ai.models.embedContent({
      model: "gemini-embedding-001",
      contents: texts,
    });
    const embeddings = (res.embeddings || []).map((e) => e.values || []);
    if (embeddings.length !== texts.length) {
      throw new Error(
        `Embedding count mismatch: got ${embeddings.length} for ${texts.length} inputs`
      );
    }
    return embeddings;
  });
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedTexts([text]);
  return vec;
}

export async function generateAnswer(
  question: string,
  context: string
): Promise<string> {
  return withRetry(async () => {
    const ai = getClient();
    const system = `You are a precise financial analyst assistant.
You answer questions about a company using ONLY the provided context.
If the answer is not in the context, say "I don't have that information in the indexed data."
Always cite the specific source section in parentheses, e.g. (Income Statement), (Balance Sheet), (Profile).
Be concise. Use plain text, no markdown tables.`;

    const prompt = `CONTEXT:
${context}

QUESTION: ${question}

ANSWER:`;

    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        systemInstruction: system,
        temperature: 0.2,
        maxOutputTokens: 600,
      },
    });
    return res.text || "No response generated.";
  });
}
