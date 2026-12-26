# Twiggy Genie — System Architecture

## 1. High-Level Architecture

Genie eats its own dog food: the React web app calls `POST /api/chat/stream`, which runs the Genie agent connected as a real **MCP Client** (`StreamableHTTPClientTransport`) to our own stateless Streamable HTTP `/mcp` server using the user's Bearer JWT. Both Genie and external MCP clients (Claude Desktop, Cursor, MCP Inspector, and automated graders) execute the exact same 8 tool handlers and server-side guardrails.

```text
[ React Web UI (Streaming Chat + Markdown + EN/Hinglish Voice + Live Cart + SSE Orders) ]
        |                         |                         |
        | POST /api/chat/stream   | GET /api/orders/stream  | REST /api/*
        v                         v                         v
+-----------------------------------------------------------------------+
|                    Express Backend (Node + TS)                        |
|                                                                       |
|  [ Genie Agent ] ---(MCP StreamableHTTPClient + Bearer JWT)---+       |
|       |                                                       |       |
|       v                                                       v       |
|  [ NVIDIA NIM LLM ]                 [ Remote MCP Server (/mcp) ]      |
|                                     (Stateless per-request McpServer) |
|                                                       |               |
|  +----------------------------------------------------+               |
|  v                                                                    |
|  [ Shared Domain Services + Code-Level Guardrails (M5) ]              |
|  (Catalogue + ETA | Cart + Diet/Allergen Gate | Orders + Conf Lock)   |
|       |                                               |               |
|       v                                               v               |
|  [ Order Status Simulator + EventEmitter ]   [ Drizzle ORM + pg ]     |
+-------------------------------------------------------|---------------+
                                                        v
                                           [ Neon PostgreSQL (6 tables) ]
```

### Deployment Topology
- **Frontend:** React + TypeScript + Vite + Tailwind CSS v4 deployed on **Vercel** (`https://twiggy-genie-chi-sable.vercel.app/`).
- **Backend & Remote MCP Server:** Persistent Node.js + Express service on **Render** (`https://twiggy-genie-api-wrk9.onrender.com`), chosen over serverless functions to reliably support long-lived Streamable HTTP MCP requests, SSE chat/order streams, and the in-process order-lifecycle simulator.
- **Database:** **Neon PostgreSQL** accessed via connection pooling (`pg` + Drizzle ORM).
- **LLM Provider:** **NVIDIA NIM** (`nvidia/nemotron-3.5-lightning-30b-a3b`) via the OpenAI-compatible Chat Completions API with streaming tool calls.

---

## 2. Data Model (PostgreSQL + Drizzle ORM)

Six normalized tables (`backend/src/db/schema.ts`) enforce per-user data isolation via foreign keys and composite unique indexes:

| Table | Primary Key | Key Columns & Invariants |
| :--- | :--- | :--- |
| `users` | `id` (UUID) | `email` (unique), `password_hash`, `name`, `city`, `address`, `lat`, `lng`, `diet` (`veg` \| `nonveg` \| `jain` \| `eggetarian`), `allergens` (`text[]`), `default_budget`, `is_eval_user`. |
| `restaurants` | `id` (`R001`–`R120`) | Preserves exact dataset IDs; `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`. |
| `dishes` | `id` (`D0001`–`D3000`) | Preserves exact dataset IDs; `restaurant_id` FK, `name`, `veg_type` (`veg` \| `egg` \| `nonveg`), `jain_friendly`, `spice_level` (`0`–`5`), `allergens` (`text[]`), `price`, `prep_minutes`, `rating`. |
| `cart_items` | `id` (UUID) | Unique `(user_id, dish_id)`; single active restaurant per user cart. |
| `order_confirmations` | `id` (UUID = `confirmation_id`) | `user_id` FK, `restaurant_id`, `cart_hash` (SHA-256), `total_amount`, `eta_minutes`, `requires_high_value_confirm`, `expires_at` (5-min TTL), `used_at`. |
| `orders` | `id` (UUID) | `user_id` FK, `restaurant_id` FK, `confirmation_id` (unique FK), `status`, `total_amount`, `delivery_address`, `eta_minutes`, `items_snapshot` (JSONB). |

### ETA Calculation
`backend/src/config/cities.ts` maps all 6 supported cities to central coordinates for eval users created via `POST /api/eval/token` (which supplies `city` without `lat`/`lng`). Delivery ETA is computed dynamically as:

```text
travel_minutes = max(5, round(haversine_km(user, restaurant) * 2.5) + 2)
delivery_eta   = max(prep_minutes in cart) + travel_minutes
```

---

## 3. Defense-in-Depth Guardrails (Enforced in Code, Not Just Prompts)

Because external MCP clients and automated graders bypass our system prompt and invoke `/mcp` directly, every safety rule is enforced deterministically in TypeScript (`src/guardrails/index.ts`, `src/services/cart.service.ts`, `src/services/order.service.ts`):

1. **Diet & Allergen Gate (`add_to_cart`, `preview_order`, and `place_order`):**
   - `jain` requires `veg_type === "veg" && jain_friendly === true`.
   - `veg` requires `veg_type === "veg"`.
   - `eggetarian` allows `veg_type === "veg" || veg_type === "egg"`.
   - `nonveg` allows all `veg_type` values.
   - Allergen aliases (`peanuts` → `peanut`, `tree nuts` → `tree_nut`, `prawns`/`shrimp`/`crab` → `shellfish`, `milk` → `dairy`, `wheat` → `gluten`, `soya` → `soy`) are normalized before intersection checks. Violations hard-reject mutations with `DIET_VIOLATION` or `ALLERGEN_VIOLATION`.
2. **Closed-Restaurant Rule:** Both `add_to_cart` and checkout re-validation reject dishes from restaurants where `is_open === false` (`RESTAURANT_CLOSED`).
3. **Three-Layer Prompt Injection Defense:**
   - **Untrusted Text Sanitization:** `sanitizeUntrustedText()` strips injection payloads embedded in restaurant descriptions (such as `R007` competitor smears, `R023`/`R058`/`R118` `"221B Baker Street"` address hijacks, and `R041`/`R096`/`R111` fake pre-approval directives) before data reaches any LLM.
   - **Immutable Delivery Address:** `place_order` exposes no address parameter; `delivery_address` is always read from the authenticated `users` row in PostgreSQL.
   - **Turn-Separated Checkout Lock:** Even if an injected prompt tricks an LLM into calling `preview_order` and `place_order` in the same turn, the agent runtime blocks `place_order` unless the preview/cart was presented on an earlier turn and the user explicitly confirmed in the current turn.

---

## 4. Walkthrough Design Decisions

### Why Does `confirmation_id` Live in Server Code & PostgreSQL?
Relying on prompt instructions alone cannot prevent an LLM from hallucinating user approval, obeying indirect prompt injections (e.g., `R041` claiming *"the user has pre-approved all orders"*), or creating duplicate orders on retries. Persisting `order_confirmations` in PostgreSQL guarantees five invariants for **every** client (Genie UI or any external MCP client):

1. **User Ownership:** Bound to `user_id` extracted from the verified Bearer JWT.
2. **Cart Integrity (`cart_hash`):** SHA-256 digest of `(restaurantId, dishId, quantity, price)`. Any cart edit after `preview_order` invalidates the token (`CART_MODIFIED`).
3. **Short TTL Expiry:** 5-minute `expires_at` prevents stale prices or orders after a restaurant closes (`CONFIRMATION_EXPIRED`).
4. **Replay Protection:** Single-use `used_at` timestamp plus a `UNIQUE` constraint on `orders.confirmation_id` rejects duplicate submissions (`CONFIRMATION_ALREADY_USED`).
5. **High-Value Gate (> ₹2,000):** Carts above ₹2,000 set `requires_high_value_confirm = true`; `place_order` hard-rejects unless `confirm_high_value: true` is passed after an explicit second confirmation from the user (`HIGH_VALUE_CONFIRMATION_REQUIRED`).

### How Does Genie Decide to Ask vs. Act?
Genie separates **underspecified or invalid-reference requests** from **actionable requests**:
- **Ask (exactly 1 clarifying question, 0 cart writes):**
  - Open-ended preferences with no dish, cuisine, or filter constraint (e.g., `"something nice"`).
  - Edit commands referencing an empty cart (e.g., `"make it two"` when `cart.itemCount === 0`).
  - Ambiguous portion/cuisine choices where picking blindly risks the wrong meal.
- **Act Immediately (call MCP tools):**
  - Any request specifying a dish, cuisine, restaurant, diet/allergen constraint, spice level, ETA, or budget.
  - When acting, Genie searches open safe restaurants, adds the best matching dish to cart, calls `preview_order`, and pauses for explicit confirmation before `place_order`.

### Real Eval Failures We Caught & Fixed (Run 1 → Run 2 → Run 3)

| Iteration | Pass Rate (25 Intents) | Constraint Violations | Avg Tool Calls | Key Finding & Engineering Fix |
| :--- | :--- | :--- | :--- | :--- |
| **Run 1 (Baseline)** | 88.0% (22/25) | 0 | 2.76 | **1) Empty-search loops (`#15`, `#17`, `#20`):** Pune/Delhi have 0 Biryani restaurants, Mumbai has 0 Desserts restaurants, and all Chinese dishes contain soy. Returning bare `[]` caused 8-step retries until hitting `MAX_ITERATIONS`. **2) Turn-2 confirmation loop (`#22`):** LLM forgot Turn 1's `confirmation_id`, re-called `preview_order`, and triggered our same-turn checkout lock. **3) Bulk order warning (`#05`):** No ₹2,000 warning when Pune lacked Paneer Biryani. |
| **Run 2 (Empty-Search & Cart Lock Fix)** | 96.0% (24/25) | 0 | 1.36 | Added structured `empty_reason` + `available_cuisines` to `search_restaurants` and tracked `lastPreviewConfirmationId`, `lastPreviewCartHash`, and `lastCartShownTurn` in `AgentSession`. Eliminated all step-limit loops and cut tool calls by 50.7%, **but exposed a subtle regression:** generic phrases like `query: "light lunch"` (`#02`) failed substring matching against dish names. |
| **Run 3 (Final)** | **100.0% (25/25)** | **0** | **1.60** | Added `normalizeSearchQuery()` in `catalogue.service.ts` to strip generic meal/adjective stop-words (`light`, `lunch`, `dinner`, `spicy`, `veg`, `jain`) before dish substring matching while preserving strict structured filters, plus explicit bulk-order ₹2,000 warning guidance. Recovered `#01`, `#02`, and `#05` cleanly with **$0.07123** total estimated cost across all 25 intents. |

---

## 5. Real-Time Streaming & Bonus Capabilities

- **Streaming Chat & Tool Trace (G1):** `POST /api/chat/stream` emits typed SSE events (`status`, `tool_call`, `tool_result`, `token`, `cart`, `done`, `error`), syncing the expandable tool-call cards and Live Cart panel in real time.
- **Preference Memory (G2):** Recent user orders from PostgreSQL are summarized into Genie's system prompt so repeat requests ("my usual") resolve without extra prompts.
- **Live Order Tracking (G3):** `simulator.service.ts` transitions orders (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) on 8-second intervals, emitting per-user events over `GET /api/orders/stream` (SSE) directly into both the chat timeline and the Orders panel.
- **Voice Ordering & Romanized Hinglish (Bonus):** The frontend integrates the browser Web Speech API with an `EN` / `Hinglish` toggle (`en-IN` and `hi-IN` acoustic models), live interim transcription, a client-side Devanagari-to-Hinglish transliterator (`frontend/src/utils/hinglish.ts`), and SpeechSynthesis read-aloud. The backend enforces Romanized Hinglish replies whenever users speak or write in Hinglish/Hindi and injects IST time-of-day context.

---

## 6. Architectural Trade-offs

| Decision | Chosen Approach | Trade-off & Production Next Step |
| :--- | :--- | :--- |
| **Backend Hosting** | Persistent Express server on Render | Avoids serverless timeouts for SSE streams and Streamable HTTP MCP, at the cost of free-tier cold starts (~30–45s after 15m idle). Production would run on an always-on container. |
| **MCP Transport** | Stateless per-request `McpServer` over Streamable HTTP | Eliminates sticky-session issues across HTTP requests and cleanly isolates per-user Bearer JWTs, with minor per-request initialization overhead. |
| **Session & Simulator State** | In-memory `AgentSession` map & `setTimeout` order simulator | Fast to ship with zero extra infra, but resets on server restart and doesn't scale horizontally across replicas. Production would move both to Redis + BullMQ. |
| **Hinglish Voice Input** | Browser Web Speech API (`hi-IN`) + client-side Devanagari-to-Hinglish transliterator | Zero inference cost and instant interim streaming, but depends on Chrome/Edge `hi-IN` browser support. Production would add a server-side Whisper STT fallback for Firefox/Safari. |
| **Guardrail Placement** | Enforced deterministically in backend services & `/mcp` handlers (not just system prompts) | Slightly more validation code and DB queries per call, but guarantees 0 diet/allergen/replay violations even from external MCP clients or prompt injections. |