# ARTHAVED NEPSE — OpenCode Project Instructions

**Project:** ARTHAVED NEPSE  
**Full Form:** Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange  
**Description:** An intelligent Nepal Stock Exchange (NEPSE) analytics and trading research platform for market data collection, historical data analysis, floorsheet intelligence, broker analysis, technical indicators, market signals, portfolio insights, and data-driven decision support.

---

## Project Identity (Required — Use Consistently)

Always refer to this project as **ARTHAVED NEPSE**.  
Full form: **Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange**.

Use this exact name in:
- Project documentation
- README.md
- OpenCode project instructions (this file)
- Claude Code instructions (`CLAUDE.md`)
- VS Code workspace settings
- Project metadata (`package.json`, etc.)
- Backup and test reports
- All commit messages and changelogs

---

## Technology Stack

- **Frontend:** Next.js 16.2.7, React 19.2.4, Tailwind CSS v4, TypeScript 5
- **Backend:** FastAPI, SQLAlchemy 2.0, PostgreSQL, Playwright
- **Data:** JSON static files, PostgreSQL database, optional Supabase/Turso

---

## Key Directories

| Directory | Purpose |
|-----------|---------|
| `src/app/` | Next.js App Router — pages and API routes |
| `src/components/` | Reusable React components |
| `src/lib/` | Helper libraries and utilities |
| `nepse-pipeline/api/` | FastAPI backend application |
| `nepse-pipeline/db/` | Database models and schema (SQLAlchemy + SQL) |
| `nepse-pipeline/pipeline/` | Data cleaning, validation, change detection |
| `nepse-pipeline/scraper/` | Web scrapers (Playwright-based) |
| `public/data/` | Static JSON data files |
| `public/sw.js` | Service worker |

---

## Development Commands

### Frontend
```bash
npm run dev      # Start Next.js dev server (http://localhost:3000)
npm run build    # Build for production
npm run start    # Start production server
npm run lint     # Run ESLint
```

### Backend
```bash
cd nepse-pipeline
pip install -r requirements.txt
python -m db.models        # Initialize database tables
uvicorn api.main:app --reload  # Run FastAPI server
```

---

## Code Rules

### Next.js 16 (Breaking Changes)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

### General Guidelines

1. **Do not rename or delete original source files unnecessarily.**
2. **Preserve original data files** — never delete or overwrite CSV, JSON, or database files without explicit permission.
3. **Create working branches** before making changes — never modify the main branch directly.
4. **Backup before migrations** — always back up the database before running migrations.
5. **Keep secrets secure** — never commit API keys, passwords, or secrets to version control.
6. **Prefer free and local tools** — avoid paid APIs and paid models when possible.
7. **Test locally** — verify changes on `http://localhost:3000` before reporting completion.

---

## Safety Rules

- ❌ Do not modify the `main` branch directly — create a working branch first.
- ❌ Do not delete original source files or data files.
- ❌ Do not overwrite original data without explicit permission.
- ❌ Do not commit API keys, passwords, or secrets.
- ✅ Do create backups before database migrations.
- ✅ Do test all changes locally before reporting.
- ✅ Do use the official project name: **ARTHAVED NEPSE**.

---

## Localhost Verification

- Frontend: http://localhost:3000 (Next.js dev server)
- Backend: http://localhost:8000 (FastAPI, when running)
- Health check: http://localhost:3000/dashboard

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
