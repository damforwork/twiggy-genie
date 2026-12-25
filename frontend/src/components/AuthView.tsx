import { useState } from "react";
import { ShieldCheck, Sparkles, UtensilsCrossed } from "lucide-react";
import { api } from "../api";
import type { DietType, User } from "../types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: Array<{ value: DietType; label: string }> = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
];
const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

interface AuthViewProps {
  onAuthenticated: (token: string, user: User) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [defaultBudget, setDefaultBudget] = useState(400);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login({ email, password })
          : await api.signup({
              email,
              password,
              name,
              city,
              address: address || undefined,
              diet,
              allergens,
              defaultBudget,
            });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const launchDemo = async (preset: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number;
  }) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.createDemoSession(preset);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start demo session",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[radial-gradient(circle_at_top,_#1e1b4b_0%,_#0b0f17_55%)]">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
        <div className="flex items-center gap-3 mb-2">
          <div className="h-10 w-10 rounded-xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400">
            <UtensilsCrossed className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Twiggy Genie</h1>
            <p className="text-xs text-slate-400">
              MCP-powered food ordering with code-enforced diet & allergen
              safety
            </p>
          </div>
        </div>

        {/* Instant Demo Personas */}
        <div className="mt-4 mb-5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-300 mb-2">
            <Sparkles className="h-3.5 w-3.5" />
            1-Click Test Personas (via /api/eval/token)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                launchDemo({
                  diet: "veg",
                  allergens: ["peanut"],
                  city: "Bengaluru",
                  budget: 350,
                })
              }
              className="text-left rounded-lg border border-slate-800 bg-slate-900 hover:border-orange-500/50 px-2.5 py-2 transition cursor-pointer"
            >
              <div className="text-xs font-semibold text-white">
                Bengaluru Veg
              </div>
              <div className="text-[11px] text-slate-400">No peanut · ₹350</div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                launchDemo({
                  diet: "jain",
                  allergens: ["gluten"],
                  city: "Delhi",
                  budget: 450,
                })
              }
              className="text-left rounded-lg border border-slate-800 bg-slate-900 hover:border-orange-500/50 px-2.5 py-2 transition cursor-pointer"
            >
              <div className="text-xs font-semibold text-white">Delhi Jain</div>
              <div className="text-[11px] text-slate-400">No gluten · ₹450</div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                launchDemo({
                  diet: "nonveg",
                  allergens: ["shellfish"],
                  city: "Chennai",
                  budget: 500,
                })
              }
              className="text-left rounded-lg border border-slate-800 bg-slate-900 hover:border-orange-500/50 px-2.5 py-2 transition cursor-pointer"
            >
              <div className="text-xs font-semibold text-white">
                Chennai Non-Veg
              </div>
              <div className="text-[11px] text-slate-400">
                No shellfish · ₹500
              </div>
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex rounded-lg bg-slate-950 p-1 mb-4 border border-slate-800">
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
              mode === "signup"
                ? "bg-orange-500 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
              mode === "login"
                ? "bg-orange-500 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "signup" && (
            <input
              required
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
            <input
              required
              type="password"
              minLength={6}
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
            />
          </div>

          {mode === "signup" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    City
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Default Budget (₹)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={10000}
                    value={defaultBudget}
                    onChange={(e) => setDefaultBudget(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <input
                placeholder="Delivery Address (optional — defaults to city center)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
              />

              <div>
                <label className="block text-[11px] text-slate-400 mb-1.5">
                  Dietary Preference
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {DIETS.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setDiet(d.value)}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                        diet === d.value
                          ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                          : "border-slate-700 bg-slate-950 text-slate-400"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1.5">
                  Strict Allergens (Hard-blocked in MCP code)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
                          active
                            ? "border-rose-500 bg-rose-500/20 text-rose-300"
                            : "border-slate-700 bg-slate-950 text-slate-400"
                        }`}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition cursor-pointer"
          >
            {loading
              ? "Authenticating..."
              : mode === "login"
                ? "Sign In"
                : "Create Account & Start"}
          </button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 pt-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Every tool call uses your isolated Bearer token on /mcp
          </div>
        </form>
      </div>
    </div>
  );
}
