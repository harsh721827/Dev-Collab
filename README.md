# Dev Collab

A full-stack collaborative coding platform featuring real-time team chat, `@ai` code generation powered by the Gemini API, a line-numbered multi-language code editor, live file synchronization, and in-browser/server-side code execution with live preview.

> **Live Demo:** [https://dev-collab-platform.ai.studio/project](https://dev-collab-platform.ai.studio/project)

## Screenshots

### Dashboard

![Dev Collab Dashboard](./public/assets/aistudio/image_59f2a8e2.png)

### Workspace (Chat, Editor & Live Preview)

![Dev Collab Workspace](./public/assets/aistudio/image_7dd53d0c.png)

## Key Features

- **Authentication & Security**: JWT authentication with `bcryptjs` password hashing, token blacklisting on logout, protected routes, and session restoration.
- **Project Management**: Create, search, open, and delete project workspaces with collaborator counts, file counts, and saved message counts.
- **Persistent Workspaces**: Projects, users, chat history, and file trees are persisted automatically to a local JSON store (`backend/db/data.json`, gitignored) so work survives restarts with zero external database setup.
- **Real-Time Collaboration (Socket.IO)**:
  - Live project chat with timestamps and saved history
  - Online collaborator presence count and active status indicators
  - Real-time typing indicators
  - Live file sync across connected collaborators
- **AI Coding Assistant (`@ai`)**: Mention `@ai` in any project chat to generate explanations or full runnable file trees directly into the explorer using the server-side `@google/genai` SDK.
- **Code Editor & File Explorer**:
  - Create and delete files, closeable tabs, and JSON project export
  - Line-numbered editor with auto-detected syntax highlighting (JS/TS/JSON/HTML/CSS/Markdown/Python/Shell/SQL), `Tab` indentation, copy button, `Ctrl/Cmd+S` save, and debounced auto-save
- **Dual Runtime Execution & In-App Terminal**:
  - **WebContainer**: Runs `npm install` and `npm start` inside the browser when cross-origin isolation is active
  - **Server-Side Runner Fallback**: Automatically runs Node.js/Express apps (with dynamic port forwarding and reverse-proxied live preview) and serves static HTML/CSS/JS sites when WebContainer is unavailable (e.g., inside embedded iframes)
  - Collapsible in-app terminal with ANSI cleanup, live stdout streaming, status badge (`Idle` / `Installing` / `Running` / `Stopped` / `Error`), stop control, and live preview iframe

## Tech Stack

- **Frontend**: React, Vite, Tailwind CSS v4, React Router, Socket.IO Client, Axios, Highlight.js, Markdown-to-JSX, RemixIcon, WebContainer API
- **Backend**: Node.js, Express, Socket.IO, JSON Web Tokens, bcryptjs, express-validator, `@google/genai`

## Getting Started

### Prerequisites
- Node.js v20+ (v22 recommended)
- A Google Gemini API key (for `@ai` generation)

### Local Setup

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY inside .env
npm run dev
```

Open `http://localhost:3000`.

### Production Build

```bash
npm run build
NODE_ENV=production npm start
```

## Demo Collaborator Accounts

Two demo collaborator accounts are seeded automatically on startup so you can test multi-user collaboration right away (configurable via `ALEX_DEMO_PASSWORD` / `MAYA_DEMO_PASSWORD`):

| Email | Default Password |
| --- | --- |
| `alex@devcollab.dev` | `alex123` |
| `maya@devcollab.dev` | `maya123` |

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | For `@ai` | Gemini API key used server-side by `backend/services/ai.service.js` |
| `JWT_SECRET` | Optional | Secret for signing JWTs (a random per-process secret is generated if unset) |
| `VITE_API_URL` | Optional | Override API/Socket base URL (defaults to same-origin) |
| `ALEX_DEMO_PASSWORD` | Optional | Password override for seeded `alex@devcollab.dev` account |
| `MAYA_DEMO_PASSWORD` | Optional | Password override for seeded `maya@devcollab.dev` account |

## Security Note

When WebContainer is unavailable, the server-side runner executes project code inside a local temporary directory on the host machine. It is intended for **local development and trusted demo environments only**. Before exposing the app publicly with untrusted users, disable the server-side runner or isolate execution inside containers (e.g., Docker/gVisor).

## Project Structure

```text
├── server.ts                  # Unified Express + Socket.IO + Vite server
├── backend/
│   ├── app.js                 # Express app & API route mounting
│   ├── config/jwt.js          # Runtime JWT secret helper
│   ├── controllers/           # Route handlers (auth, projects, AI)
│   ├── db/
│   │   ├── db.js              # Store init & demo collaborator seeding
│   │   └── store.js           # Atomic JSON-backed store
│   ├── middleware/            # JWT auth guard & blacklist check
│   ├── models/                # User & Project models
│   ├── routes/                # REST endpoints
│   └── services/              # Business logic, AI SDK, runner proxy, Redis mock
└── src/
    ├── auth/                  # Protected route wrapper
    ├── components/            # CodeEditor & TerminalPanel
    ├── config/                # Axios, Socket.IO, WebContainer clients
    ├── context/               # User auth context
    ├── routes/                # App routing
    └── screens/               # Login, Register, Home, Project
```

## License

This project is licensed under the [MIT License](LICENSE).
