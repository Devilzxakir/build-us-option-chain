import { NextRequest, NextResponse } from "next/server";
import { getStore } from "@/lib/rag/store";
import { buildCompanyDocuments } from "@/lib/rag/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOP_K = 6;
const MIN_SCORE = 0.3;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = body?.action as string;
    const symbol = (body?.symbol as string)?.toUpperCase();
    const question = (body?.question as string)?.trim();

    if (!symbol) {
      return NextResponse.json(
        { error: "symbol is required" },
        { status: 400 }
      );
    }

    if (action === "ingest") {
      const docs = await buildCompanyDocuments(symbol);
      const store = getStore();
      store.deleteSymbol(symbol);
      const added = store.upsert(symbol, docs.chunkTexts, undefined, docs.baseMeta);
      await store.flush();
      return NextResponse.json({
        ok: true,
        symbol: docs.symbol,
        name: docs.name,
        chunks: added,
        totalForSymbol: store.symbolChunkCount(symbol),
      });
    }

    if (action === "query") {
      if (!question) {
        return NextResponse.json(
          { error: "question is required for query action" },
          { status: 400 }
        );
      }
      const store = getStore();
      const have = store.symbolChunkCount(symbol);
      if (have === 0) {
        return NextResponse.json(
          {
            error: `No indexed data for ${symbol}. Call action=ingest first.`,
            needsIngest: true,
          },
          { status: 404 }
        );
      }
      const results = store.searchByText(question, TOP_K, symbol);
      const usable = results.filter((r) => r.score >= MIN_SCORE);
      if (usable.length === 0) {
        return NextResponse.json({
          ok: true,
          symbol,
          answer: "I don't have that information in the indexed data.",
          sources: [],
        });
      }
      const answer = usable
        .map(
          (r) =>
            `--- (match ${(r.score * 100).toFixed(0)}%) ---\n${r.chunk.text}`
        )
        .join("\n\n");
      return NextResponse.json({
        ok: true,
        symbol,
        answer,
        sources: usable.map((r) => ({
          score: Number(r.score.toFixed(3)),
          preview: r.chunk.text.slice(0, 200),
        })),
      });
    }

    return NextResponse.json(
      { error: "action must be 'ingest' or 'query'" },
      { status: 400 }
    );
  } catch (err: any) {
    console.error("RAG error:", err);
    return NextResponse.json(
      { error: err?.message || "RAG request failed" },
      { status: 500 }
    );
  }
}
