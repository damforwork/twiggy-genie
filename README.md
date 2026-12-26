# Twiggy Genie — AI Food Ordering over Remote MCP

Twiggy Genie is a three-tier food-ordering platform built across 6 Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) consisting of:
1. **Twiggy Commerce API** — Express + PostgreSQL (Neon + Drizzle ORM) seeded with 120 restaurants and 3,000 dishes, distance-based ETA calculation, per-user cart isolation, confirmation-token checkout, and a live order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Remote Streamable HTTP MCP Server (`/mcp`)** — Stateless, per-user Bearer-authenticated MCP server exposing 8 strongly typed tools with deterministic server-side safety guardrails.
3. **Genie Web App** — React + TypeScript + Tailwind CSS streaming chat interface connected to our own `/mcp` endpoint, featuring Markdown rendering, expandable tool-call traces, a live cart panel, SSE real-time order tracking, and **live Bonus features** (Voice Ordering via Speech-to-Text/TTS with an `EN` / `Hinglish` toggle, Romanized Hinglish support, and IST time-of-day context).

## Live Deployment
- **Genie Web App:** `https://twiggy-genie-chi-sable.vercel.app/`
- **Backend API & Remote MCP Endpoint:** `https://twiggy-genie-api-wrk9.onrender.com/mcp`
- **Health Check:** `https://twiggy-genie-api-wrk9.onrender.com/health`

*(Note: The backend runs on Render's free tier; the first request after 15 minutes of inactivity may take ~30–45 seconds to cold-start.)*

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+
- PostgreSQL database (Neon recommended)
- OpenAI-compatible LLM API key (configured for NVIDIA NIM)

### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```

Fill in `backend/.env` (see [`backend/.env.example`](./backend/.env.example)):
```env
PORT=4000
DATABASE_URL="postgresql://<user>:<password>@<host>/<db>?sslmode=require"
JWT_SECRET="<64-char-random-hex>"
LLM_BASE_URL="[https://integrate.api.nvidia.com/v1](https://integrate.api.nvidia.com/v1)"
LLM_API_KEY="nvapi-<your-key>"
LLM_MODEL="nvidia/nemotron-3.5-lightning-30b-a3b"
```

Push the schema and seed all 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`):
```bash
npm run db:push
npm run db:seed
npm run dev
```

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
*(See [`frontend/.env.example`](./frontend/.env.example) — defaults to `VITE_API_URL="http://localhost:4000"`.)*

Open `http://localhost:5173`. Use the **1-Click Test Personas** or create an account to start ordering.

---

## Test Logins & Eval Token Contract

- **1-Click Demo Personas (Web UI):** Open `https://twiggy-genie-chi-sable.vercel.app/` and click **Bengaluru Veg**, **Delhi Jain**, or **Chennai Non-Veg** — each provisions a fresh isolated test user via `POST /api/eval/token`.
- **Custom Signup / Login:** Register any email + 6-character password with custom city, diet, allergens, and budget via **Create Account** or `POST /api/auth/signup`.
- **Programmatic Bearer Token (Automated Graders / MCP Clients):**

```bash
curl -s -X POST [https://twiggy-genie-api-wrk9.onrender.com/api/eval/token](https://twiggy-genie-api-wrk9.onrender.com/api/eval/token) \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 350
  }'
```

Response:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "...", "city": "Bengaluru", "diet": "veg", "allergens": ["peanut"], "defaultBudget": 350 }
}
```
Supported `diet` values: `"veg"`, `"jain"`, `"eggetarian"`, `"nonveg"`.

---

## Connecting External MCP Clients

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- **Transport Type:** `Streamable HTTP`
- **URL:** `https://twiggy-genie-api-wrk9.onrender.com/mcp` (or `http://localhost:4000/mcp` locally)
- **Header:** `Authorization: Bearer <token-from-eval-endpoint>`

### Cursor / Claude Desktop (`mcpServers` config)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "[https://twiggy-genie-api-wrk9.onrender.com/mcp](https://twiggy-genie-api-wrk9.onrender.com/mcp)",
      "headers": {
        "Authorization": "Bearer <YOUR_BEARER_TOKEN>"
      }
    }
  }
}
```

### Exposed MCP Tools (8)
| Tool | Purpose | Code-Enforced Guardrails |
| :--- | :--- | :--- |
| `search_restaurants` | Filter open restaurants & safe dishes by city, cuisine, price, rating, spice, ETA | Auto-applies user diet & allergens; strips prompt injections; returns `empty_reason` + `available_cuisines` |
| `get_menu` | Retrieve restaurant menu (`R001`–`R120`) with per-dish ETA & safety flags | Marks unsafe items with `safe_for_user: false` and `blocked_reason`; sanitizes description |
| `add_to_cart` | Add/update/remove (`quantity: 0`) dishes in user's cart | Hard-blocks closed restaurants, diet violations, and allergens; enforces single restaurant per cart |
| `view_cart` | Inspect current cart, total, ETA, budget & high-value flags | Strictly scoped to authenticated `user_id` |
| `preview_order` | Re-validates cart and mints a 5-min `confirmation_id` bound to cart hash | Re-checks closed/diet/allergens; flags `requires_high_value_confirm` above ₹2,000 |
| `place_order` | Places order and starts live simulator (`PLACED → DELIVERED`) | Rejects missing/expired/reused/cart-mismatched `confirmation_id`; enforces `confirm_high_value=true` > ₹2,000; locks delivery address to DB profile |
| `track_order` | Returns live order status & ETA | Scoped to authenticated user |
| `cancel_order` | Cancels order while `PLACED`, `ACCEPTED`, or `PREPARING` | Stops simulator and pushes SSE `CANCELLED` event |

---

## Testing & M6 Evaluations

### Unit Tests (Guardrails, Prompt-Injection Sanitizer & ETA)
```bash
cd backend
npm test
```
All 5 unit tests pass (`diet matrix`, `allergen alias normalization`, `closed/diet/allergen cart blocks`, `prompt-injection payload stripping`, and `distance-based ETA`).

### Reproducible End-to-End Evals (M6)
Start the backend (`npm run dev`), then run 25+ intents from `data/twiggy_genie_v1/intents.json`:
```bash
cd backend
npm run eval
# Or run all 40 intents:
npm run eval -- --count=40
```

### Honest M6 Evaluation Results (25 Intents, Model: `nvidia/nemotron-3.5-lightning-30b-a3b`)

| Metric | Run 1 (Baseline) | Run 2 (Empty-Search & Cart Lock Fix) | Run 3 (Final) |
| :--- | :--- | :--- | :--- |
| **Intents Run** | 25 | 25 | **25** |
| **Task Success Rate** | 88.0% (22/25) | 96.0% (24/25) | **100.0% (25/25)** |
| **Constraint Violations** | 0 | 0 | **0** |
| **Step-Limit Failures** | 3 | 0 | **0** |
| **Avg Tool Calls / Intent** | 2.76 | 1.36 | **1.60** |
| **Avg Latency (P95)** | 23.12s (47.60s) | 23.01s (59.26s) | **22.33s (54.55s)** |
| **Total Tokens** | 389,588 | 270,982 | **310,538** |
| **Estimated Cost** | $0.08749 ($0.00350/intent) | $0.06237 ($0.00250/intent) | **$0.07123 ($0.00285/intent)** |

Full per-intent logs are saved in [`evals/results.json`](./evals/results.json). See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for root-cause analysis of Run 1/Run 2 failures, data model, and architectural trade-offs.

---

## Feature Status

| Track | Feature | Status |
| :--- | :--- | :--- |
| **M1** | Auth, User Profile, Per-User Cart & Order Isolation | Complete |
| **M2** | Commerce API (120 restaurants, 3,000 dishes, distance ETA, order simulator) | Complete |
| **M3** | Remote Streamable HTTP MCP Server (`/mcp`, 8 typed tools, Bearer auth) | Complete |
| **M4** | Genie Streaming React Web Agent connected to own `/mcp` | Complete |
| **M5** | Code-Level Guardrails (diet, allergens, closed kitchens, prompt injection, `confirmation_id` lock, ₹2,000 double-confirm) | Complete |
| **M6** | Reproducible Automated Evals (`evals/run_evals.ts`, 25/25 pass, 0 violations) | Complete |
| **G1** | Streaming Replies, Markdown Tables & Expandable Tool Traces | Complete |
| **G2** | Order History & Preference Memory ("my usual") | Complete |
| **G3** | Live Order Tracking via SSE (`PLACED → DELIVERED`) | Complete |
| **Bonus** | Voice Ordering (STT + TTS with `EN` / `Hinglish` toggle), Romanized Hinglish Replies, IST Time-of-Day Context | Complete |

---

## AI Usage Log
- **Architecture & Planning:** Used Gemini to design the three-tier Commerce API → Remote MCP → Genie Web Agent layout, Drizzle PostgreSQL schema, and code-level guardrail contract.
- **Implementation & Debugging:** Used Gemini as a pair programmer while building Express/Drizzle services, Streamable HTTP MCP wiring, React SSE streaming, client-side Devanagari-to-Hinglish voice transliteration, and deployment troubleshooting (Vercel `VITE_` env vars, Render cold starts, NVIDIA NIM configuration).
- **Verification & Ownership:** Independently executed all unit tests (`npm test`), local and live `curl`/MCP Inspector checks, live incognito UI tests, and three iterative M6 eval runs (`88% → 96% → 100%`) to verify every failure mode and fix.