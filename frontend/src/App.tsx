import { useEffect, useRef, useState } from "react";
import {
  LogOut,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, streamChat, subscribeOrderStream } from "./api";
import { AuthView } from "./components/AuthView";
import { RightPanel } from "./components/RightPanel";
import { ToolTraceCard } from "./components/ToolTraceCard";
import { toHinglish } from "./utils/hinglish";
import type {
  Cart,
  ChatMessage,
  OrderSummary,
  OrderUpdateEvent,
  User,
} from "./types";

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Kuch light aur tasty dikhao under ₹250",
  "Suggest something good for right now",
  "Show my cart preview",
];

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  readonly length: number;
  [index: number]: { transcript: string };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<SpeechRecognitionResultLike>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function App() {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem("twiggy_token"),
  );
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [sessionId, setSessionId] = useState(() => `web-${Date.now()}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);

  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);

  // Bonus: Voice Ordering (STT + TTS) with English & Hinglish toggle
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, statusText]);

  // Cleanup active speech recognition on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  // Restore session on load
  useEffect(() => {
    if (!token) {
      setAuthChecked(true);
      return;
    }
    Promise.all([api.getMe(token), api.getCart(token), api.listOrders(token)])
      .then(([meRes, cartRes, ordersRes]) => {
        setUser(meRes.user);
        setCart(cartRes);
        setOrders(ordersRes.orders);
      })
      .catch(() => {
        localStorage.removeItem("twiggy_token");
        setToken(null);
      })
      .finally(() => setAuthChecked(true));
  }, [token]);

  // Live SSE Order Tracking (G3) pushed into both Orders Panel & Chat Timeline
  const userId = user?.id;
  useEffect(() => {
    if (!token || !userId) return;
    const es = subscribeOrderStream(token, (evt: OrderUpdateEvent) => {
      api
        .listOrders(token)
        .then((r) => setOrders(r.orders))
        .catch(() => {});
      setMessages((prev) => [
        ...prev,
        {
          id: `sse-${evt.orderId}-${evt.status}-${Date.now()}`,
          role: "system",
          content: `Live Order Update (${evt.orderId.slice(0, 8)}): Status is now ${evt.status.replace(/_/g, " ")}${
            evt.status === "DELIVERED" || evt.status === "CANCELLED"
              ? ""
              : ` · ETA ~${evt.etaMinutes} min`
          }`,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
    });
    return () => es.close();
  }, [token, userId]);

  const handleAuthenticated = (newToken: string, newUser: User) => {
    localStorage.setItem("twiggy_token", newToken);
    setToken(newToken);
    setUser(newUser);
    setMessages([]);
  };

  const handleLogout = () => {
    localStorage.removeItem("twiggy_token");
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
  };

  const speakText = (text: string) => {
    if (
      !ttsEnabled ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    )
      return;
    window.speechSynthesis.cancel();
    const cleaned = text
      .replace(/[*#|`_]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const utterance = new SpeechSynthesisUtterance(cleaned.slice(0, 350));
    const hasDevanagari = /[\u0900-\u097F]/.test(cleaned);
    utterance.lang = hasDevanagari ? "hi-IN" : "en-IN";
    window.speechSynthesis.speak(utterance);
  };

  const sendMessage = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || !token || sending) return;

    setInput("");
    setVoiceError(null);
    setSending(true);
    setStatusText("Connecting to Twiggy MCP...");

    const now = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const assistantMsgId = `asst-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: `usr-${Date.now()}`, role: "user", content: text, timestamp: now },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        toolTrace: [],
        streaming: true,
        timestamp: now,
      },
    ]);

    await streamChat(token, text, sessionId, {
      onStatus: (msg) => setStatusText(msg),
      onToolCall: (entry) => {
        setStatusText(`Running MCP tool: ${entry.tool}...`);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, toolTrace: [...(m.toolTrace ?? []), entry] }
              : m,
          ),
        );
      },
      onToolResult: (resEntry) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  toolTrace: (m.toolTrace ?? []).map((t) =>
                    t.step === resEntry.step
                      ? {
                          ...t,
                          result: resEntry.result,
                          isError: resEntry.isError,
                          durationMs: resEntry.durationMs,
                          pending: false,
                        }
                      : t,
                  ),
                }
              : m,
          ),
        );
      },
      onToken: (chunk) => {
        setStatusText(null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m,
          ),
        );
      },
      onCart: (freshCart) => setCart(freshCart),
      onDone: ({ reply, toolTrace, metrics }) => {
        setStatusText(null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: reply, toolTrace, metrics, streaming: false }
              : m,
          ),
        );
        speakText(reply);
        api
          .listOrders(token)
          .then((r) => setOrders(r.orders))
          .catch(() => {});
      },
      onError: (errMsg) => {
        setStatusText(null);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: `Error: ${errMsg}`, streaming: false }
              : m,
          ),
        );
      },
    });

    setSending(false);
    setStatusText(null);
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionInstance;
          webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceError(
        "Voice recognition is not supported in this browser. Try Chrome or Edge.",
      );
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setVoiceError(null);
    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.continuous = false;
    rec.interimResults = true;

    let sent = false;
    let latestTranscript = "";

    rec.onresult = (e) => {
      let finalText = "";
      let interimText = "";

      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const chunk = res[0]?.transcript ?? "";
        if (res.isFinal) finalText += chunk;
        else interimText += chunk;
      }

      const rawLive = (finalText || interimText).trim();
      const liveText = voiceLang === "hi-IN" ? toHinglish(rawLive) : rawLive;
      if (liveText) {
        latestTranscript = liveText;
        setInput(liveText);
      }

      if (finalText.trim() && !sent) {
        sent = true;
        rec.stop();
        setListening(false);
        const readyText =
          voiceLang === "hi-IN"
            ? toHinglish(finalText.trim())
            : finalText.trim();
        void sendMessage(readyText);
      }
    };

    rec.onerror = (e) => {
      setListening(false);
      if (e.error === "language-not-supported") {
        setVoiceError(
          "Hinglish (hi-IN) speech recognition is not supported in this browser. Use Chrome/Edge or switch to EN.",
        );
      } else if (e.error === "no-speech") {
        setVoiceError(
          "No speech detected. Check your mic input and try again.",
        );
      } else if (e.error !== "aborted") {
        setVoiceError(`Voice error: ${e.error}`);
      }
    };

    rec.onend = () => {
      setListening(false);
      if (!sent && latestTranscript.trim()) {
        sent = true;
        void sendMessage(latestTranscript.trim());
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleResetChat = async () => {
    if (!token) return;
    await api.resetChat(token, sessionId).catch(() => {});
    setSessionId(`web-${Date.now()}`);
    setMessages([]);
  };

  const handleUpdateQty = async (dishId: string, nextQty: number) => {
    if (!token) return;
    const updated = await api.updateCartItem(token, {
      dishId,
      quantity: Math.max(0, nextQty),
      mode: "set",
    });
    setCart(updated);
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCart(await api.clearCart(token));
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    await api.cancelOrder(token, orderId);
    const res = await api.listOrders(token);
    setOrders(res.orders);
  };

  if (!authChecked) {
    return (
      <div className="h-screen flex items-center justify-center text-sm text-slate-400">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!token || !user) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="h-screen flex flex-col bg-[#0b0f17] text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400">
            <UtensilsCrossed className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">
              Twiggy Genie
            </div>
            <div className="text-[11px] text-slate-400">
              Remote MCP Agent · Streamable HTTP
            </div>
          </div>
        </div>

        {/* Active Safety Profile Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-200">
            📍 {user.city}
          </span>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-emerald-300 font-medium">
            {user.diet.toUpperCase()}
          </span>
          <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-rose-300 flex items-center gap-1">
            <ShieldCheck className="h-3 w-3" />
            {user.allergens.length > 0
              ? `No ${user.allergens.join(", ")}`
              : "No Allergens"}
          </span>
          <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">
            Budget ₹{user.defaultBudget}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Toggle voice read-aloud"
            onClick={() => setTtsEnabled((v) => !v)}
            className={`p-2 rounded-lg border transition cursor-pointer ${
              ttsEnabled
                ? "border-orange-500/50 bg-orange-500/20 text-orange-300"
                : "border-slate-800 bg-slate-950 text-slate-400 hover:text-white"
            }`}
          >
            {ttsEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            title="Reset conversation"
            onClick={handleResetChat}
            className="p-2 rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Sign out"
            onClick={handleLogout}
            className="p-2 rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-rose-400 transition cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Chat Column */}
        <main className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="max-w-xl mx-auto mt-10 text-center space-y-4">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-xs text-orange-300">
                  <Sparkles className="h-3.5 w-3.5" /> English, Hinglish & Voice
                  Ready
                </div>
                <h2 className="text-2xl font-bold text-white">
                  What are you craving in {user.city}, {user.name.split(" ")[0]}
                  ?
                </h2>
                <p className="text-xs text-slate-400">
                  Genie searches open restaurants, enforces your{" "}
                  <strong className="text-slate-200">{user.diet}</strong> diet
                  and allergen rules in server code, and always previews before
                  placing an order.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="text-left rounded-xl border border-slate-800 bg-slate-900/80 hover:border-orange-500/40 px-3.5 py-2.5 text-xs text-slate-300 transition cursor-pointer"
                    >
                      “{q}”
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              if (msg.role === "system") {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <div className="rounded-full border border-sky-500/30 bg-sky-500/10 px-3.5 py-1 text-[11px] text-sky-300">
                      🛵 {msg.content} · {msg.timestamp}
                    </div>
                  </div>
                );
              }

              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-2xl rounded-2xl px-4 py-3 ${
                      isUser
                        ? "bg-orange-500 text-white"
                        : "bg-slate-900 border border-slate-800 text-slate-100 w-full"
                    }`}
                  >
                    {!isUser && msg.toolTrace && msg.toolTrace.length > 0 && (
                      <ToolTraceCard trace={msg.toolTrace} />
                    )}

                    <div className="text-sm leading-relaxed space-y-2 overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_strong]:text-white [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-700 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_td]:border [&_td]:border-slate-800 [&_td]:px-2 [&_td]:py-1">
                      <Markdown remarkPlugins={[remarkGfm]}>
                        {msg.content || (msg.streaming ? "…" : "")}
                      </Markdown>
                    </div>

                    <div
                      className={`mt-1.5 flex items-center justify-between text-[10px] ${
                        isUser ? "text-orange-100" : "text-slate-500"
                      }`}
                    >
                      <span>{msg.timestamp}</span>
                      {msg.metrics && (
                        <span>
                          {msg.metrics.toolCalls} tool(s) ·{" "}
                          {(msg.metrics.latencyMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {statusText && (
              <div className="text-xs text-amber-300/90 animate-pulse pl-1">
                ⚡ {statusText}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {voiceError && (
            <div className="border-t border-rose-500/30 bg-rose-950/40 px-4 py-1.5 text-xs text-rose-300">
              {voiceError}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="border-t border-slate-800 bg-slate-900/80 p-3 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              title={`Voice ordering (${voiceLang === "hi-IN" ? "Hinglish" : "English"})`}
              className={`p-2.5 rounded-xl border transition cursor-pointer shrink-0 ${
                listening
                  ? "border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse"
                  : "border-slate-700 bg-slate-950 text-slate-300 hover:border-orange-500/50"
              }`}
            >
              {listening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setVoiceError(null);
                setVoiceLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"));
              }}
              disabled={listening}
              title="Switch voice recognition language (English / Hinglish)"
              className={`px-2.5 py-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer shrink-0 ${
                voiceLang === "hi-IN"
                  ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                  : "border-slate-700 bg-slate-950 text-slate-300 hover:border-orange-500/50"
              }`}
            >
              {voiceLang === "hi-IN" ? "Hinglish" : "EN"}
            </button>

            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={
                listening
                  ? voiceLang === "hi-IN"
                    ? "Listening (Hinglish)... speak your order"
                    : "Listening (English)... speak your order"
                  : "Ask Genie to order food, edit cart, or track orders..."
              }
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-40 px-4 py-2.5 text-sm font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </main>

        {/* Right Live Cart + Live SSE Orders Panel */}
        <RightPanel
          cart={cart}
          orders={orders}
          onUpdateQty={handleUpdateQty}
          onClearCart={handleClearCart}
          onQuickPreview={() =>
            void sendMessage(
              "Please preview my cart so I can confirm the order",
            )
          }
          onCancelOrder={handleCancelOrder}
        />
      </div>
    </div>
  );
}
