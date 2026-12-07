# BriefReady

Hackathon MVP for turning raw project requests into structured, actionable briefs.

## Tech Stack

- **Frontend:** React + Vite + Tailwind CSS
- **Backend:** Node.js + Express
- **Database:** PostgreSQL via Supabase (configured via environment variables)
- **AI:** NVIDIA NIM API (server-side integration)

## Project Structure

```
briefready/
├── backend/          # Express API server
│   ├── src/
│   │   └── index.js  # Express app & /api/health endpoint
│   └── package.json
├── frontend/         # React + Vite + Tailwind CSS client
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   └── package.json
├── .env.example      # Environment variable template
├── .gitignore
└── README.md
```

## Setup

1. **Copy environment variables:**
   ```bash
   cp .env.example backend/.env
   cp .env.example frontend/.env
   ```
   Fill in your Supabase and NVIDIA NIM credentials in `backend/.env` as needed. Never commit `.env` files.

2. **Install dependencies:**
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```

## Running the Application

Start the backend server (port 3001 by default):
```bash
cd backend
npm run dev
```

In a separate terminal, start the frontend dev server (port 5173 by default):
```bash
cd frontend
npm run dev
```

## Health Check

Verify the backend is running:
```bash
curl http://localhost:3001/api/health
```
