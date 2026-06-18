"use client";

import { useState, useRef, useEffect } from "react";

type Source = { score: number; preview: string };

type Message = {
  role: "user" | "assistant" | "system";
  text: string;
  sources?: Source[];
};

interface Props {
  symbol: string;
}

export default function RagChat({ symbol }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ingested, setIngested] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [chunks, setChunks] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, open]);

  useEffect(() => {
    if (!open || ingested || ingesting) return;
    setMessages([
      {
        role: "system",
        text: `Welcome to Financial AI for ${symbol}. Indexing company data from Yahoo Finance...`,
      },
    ]);
    runIngest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, symbol]);

  async function runIngest() {
    setIngesting(true);
    setError(null);
    setMessages([]);
    try {
      const res = await fetch("/api/rag", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "ingest", symbol }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Ingest failed");
      setIngested(true);
      setChunks(json.chunks || 0);
      setMessages([
        {
          role: "system",
          text: `Indexed ${json.chunks} chunks for ${json.symbol}${
            json.name ? ` (${json.name})` : ""
          }. Ask me anything about its financials.`,
        },
      ]);
    } catch (e: any) {
      setError(e?.message || "Failed to load company data");
    } finally {
      setIngesting(false);
    }
  }

  async function send() {
    const q = input.trim();
    if (!q || busy) return;
    if (!ingested) {
      setError("Wait for indexing to finish first.");
      return;
    }
    setInput("");
    setMessages((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rag", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "query", symbol, question: q }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Query failed");
      setMessages((m) => [
        ...m,
        { role: "assistant", text: json.answer, sources: json.sources },
      ]);
    } catch (e: any) {
      setError(e?.message || "Query failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-4 right-4 z-[100] font-sans">
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-full px-4 py-3 shadow-lg flex items-center gap-2"
          aria-label="Open AI assistant"
        >
          <span className="text-lg">🤖</span>
          <span className="text-sm font-semibold">Ask AI</span>
        </button>
      )}

      {open && (
        <div className="w-96 max-w-[92vw] h-[560px] max-h-[80vh] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white">
            <div className="flex flex-col">
              <span className="text-sm font-bold">Financial AI · {symbol}</span>
              <span className="text-[10px] opacity-80">
                {ingesting
                  ? "Indexing company data…"
                  : ingested
                  ? `${chunks} chunks indexed · Yahoo Finance`
                  : "Ready"}
              </span>
            </div>
            <div className="flex gap-1">
              {ingested && (
                <button
                  onClick={runIngest}
                  disabled={ingesting}
                  className="text-xs bg-white/20 hover:bg-white/30 disabled:opacity-50 rounded px-2 py-1"
                  title="Re-index"
                >
                  ↻
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                className="text-xs bg-white/20 hover:bg-white/30 rounded px-2 py-1"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-3 space-y-2 text-sm bg-gray-50 dark:bg-gray-950"
          >
            {messages.length === 0 && !ingesting && (
              <div className="text-gray-500 dark:text-gray-400 text-center mt-8 text-xs">
                Ask about revenue, margins, debt, cash flow, etc.
              </div>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                className={`rounded-lg px-3 py-2 ${
                  m.role === "user"
                    ? "ml-8 bg-indigo-600 text-white"
                    : m.role === "system"
                    ? "mx-auto text-center text-xs text-gray-500 dark:text-gray-400 bg-transparent"
                    : "mr-8 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100"
                }`}
              >
                {m.role === "system" ? (
                  <span>{m.text}</span>
                ) : (
                  <>
                    <div className="whitespace-pre-wrap leading-relaxed">
                      {m.text}
                    </div>
                    {m.sources && m.sources.length > 0 && (
                      <details className="mt-2 text-[10px] text-gray-500 dark:text-gray-400">
                        <summary className="cursor-pointer">
                          {m.sources.length} source
                          {m.sources.length === 1 ? "" : "s"}
                        </summary>
                        <div className="mt-1 space-y-1">
                          {m.sources.map((s, k) => (
                            <div
                              key={k}
                              className="bg-gray-100 dark:bg-gray-900 rounded p-1.5"
                            >
                              <div className="font-mono">
                                score {s.score}
                              </div>
                              <div>{s.preview}…</div>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </>
                )}
              </div>
            ))}
            {busy && (
              <div className="mr-8 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-gray-500 dark:text-gray-400 text-xs">
                Thinking…
              </div>
            )}
          </div>

          {error && (
            <div className="px-3 py-2 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-xs border-t border-red-200 dark:border-red-800">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex gap-2 p-3 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                ingested
                  ? "Ask about revenue, margins, debt…"
                  : "Indexing…"
              }
              disabled={!ingested || busy}
              className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!ingested || busy || !input.trim()}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
