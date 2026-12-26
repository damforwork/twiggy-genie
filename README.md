# Twiggy Genie — AI Food Ordering over Remote MCP

Twiggy Genie is a three-tier food-ordering platform built across 6 Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) consisting of:
1. **Twiggy Commerce API** — Express + PostgreSQL (Neon + Drizzle ORM) seeded with 120 restaurants and 3,000 dishes, distance-based ETA calculation, cart isolation, confirmation-token checkout, and a live order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Remote Streamable HTTP MCP Server (`/mcp`)** — Stateless, per-user Bearer-authenticated MCP server exposing 8 strongly typed tools with deterministic server-side safety guardrails.
3. **Genie Web App** — React + TypeScript + Tailwind CSS streaming chat interface connected to our own `/mcp` endpoint, featuring expandable tool-call traces, a live cart panel, SSE real-time order tracking, and **live Bonus features** (Voice Ordering via Speech-to-Text/TTS, Hinglish support, and time-of-day context).

## Live Deployment
- **Genie Web App:** `https://YOUR-FRONTEND.vercel.app`
- **Backend API & Remote MCP Endpoint:** `https://YOUR-BACKEND.onrender.com/mcp`
- **Health Check:** `https://YOUR-BACKEND.onrender.com/health`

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