# BriefReady

BriefReady turns raw client project requests into grounded, evidence-backed briefs using a two-chat AI architecture (a freelancer/developer analysis workspace and a separate, shareable client interview experience).

## Tech Stack

- **Frontend:** React + Vite + Tailwind CSS
- **Backend:** Node.js + Express + Zod
- **Database:** PostgreSQL via Supabase (migrations `001`–`006` in `backend/supabase/migrations/`)
- **AI:**
  - Google Gemini Interactions API (`@google/genai`, `gemini-3.5-flash-lite` / `gemini-3.1-flash-lite`) for stateful two-chat developer analysis and client interviews
  - NVIDIA NIM API (`nvidia/nemotron-3.5-bolt-e4b`) for fallback/opening-question & clarification endpoints

## Project Structure

```text
briefready/
├── backend/
│   ├── src/
│   │   ├── app.js                  # Express app & error handling
│   │   ├── index.js                # Server entrypoint & AI provider wiring
│   │   ├── db/supabase.js          # Supabase repository (briefs, interviews, tokens)
│   │   ├── routes/                 # /api/health, /api/briefs, /api/interview
│   │   ├── schemas/                # Zod schemas & flexible v2 envelope
│   │   ├── services/
│   │   │   ├── geminiInteractions.js  # Two-chat Gemini Interactions & expiry recovery
│   │   │   └── nvidiaNim.js           # NVIDIA NIM client & core prompts
│   │   ├── training/               # Isolated knowledge library & full-library loader
│   │   └── validators/             # Verbatim quote grounding & interview completion guard
│   ├── supabase/migrations/        # SQL migrations 001 through 006
│   └── tests/                      # Node test runner suite (65 tests)
├── frontend/
│   ├── src/                        # Freelancer dashboard & standalone /interview/:token UI
│   └── tests/                      # Frontend integration tests
├── .env.example                    # Environment variable template (never commit .env)
└── README.md
```

## Setup

1. **Copy environment variables:**
   ```bash
   cp .env.example backend/.env
   ```
   Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `NVIDIA_NIM_API_KEY` in `backend/.env`. Never commit `.env` files or expose backend keys in `frontend/`.

2. **Install dependencies:**
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```

3. **Apply Supabase migrations (`001`–`006`):**
   Ensure migrations in `backend/supabase/migrations/` are applied to your Supabase project (`supabase db push`).

## Running the Application

Start the backend server (port `3001` by default):
```bash
cd backend
npm run dev
```

In a separate terminal, start the frontend dev server (port `5173` by default):
```bash
cd frontend
npm run dev
```

## Testing & Verification

Run backend tests:
```bash
cd backend && npm test
```

Run frontend integration tests and production build:
```bash
cd frontend && npm test && npm run build
```

Verify the health endpoint:
```bash
curl http://localhost:3001/api/health
```
