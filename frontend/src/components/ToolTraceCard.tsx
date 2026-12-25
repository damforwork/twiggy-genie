import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type { ToolTraceEntry } from "../types";

export function ToolTraceCard({ trace }: { trace: ToolTraceEntry[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  if (trace.length === 0) return null;

  return (
    <div className="mb-2.5 space-y-1.5">
      {trace.map((item, idx) => {
        const isOpen = openIndex === idx;
        const resultObj =
          item.result && typeof item.result === "object"
            ? (item.result as Record<string, unknown>)
            : null;
        const errorCode =
          item.isError && resultObj?.code ? String(resultObj.code) : null;

        return (
          <div
            key={`${item.step}-${item.tool}`}
            className={`rounded-lg border text-xs overflow-hidden ${
              item.isError
                ? "border-rose-500/40 bg-rose-950/30"
                : "border-slate-700/80 bg-slate-950/70"
            }`}
          >
            <button
              type="button"
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-slate-800/40 transition cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.pending ? (
                  <Loader2 className="h-3.5 w-3.5 text-amber-400 animate-spin shrink-0" />
                ) : item.isError ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                )}
                <Wrench className="h-3 w-3 text-slate-500 shrink-0" />
                <span className="font-mono font-semibold text-orange-300 truncate">
                  {item.tool}
                </span>
                {errorCode && (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-mono text-rose-300">
                    {errorCode}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                {item.durationMs !== undefined && (
                  <span>{item.durationMs}ms</span>
                )}
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </div>
            </button>

            {isOpen && (
              <div className="border-t border-slate-800 px-3 py-2 space-y-2 bg-slate-950/90 font-mono text-[11px]">
                <div>
                  <div className="text-slate-500 mb-0.5">Arguments</div>
                  <pre className="overflow-x-auto text-slate-300 whitespace-pre-wrap">
                    {JSON.stringify(item.args, null, 2)}
                  </pre>
                </div>
                {item.result !== undefined && (
                  <div>
                    <div className="text-slate-500 mb-0.5">Result</div>
                    <pre className="overflow-x-auto max-h-52 text-slate-300 whitespace-pre-wrap">
                      {JSON.stringify(item.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
