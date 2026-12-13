# ARTHAVED NEPSE

**Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange**

An intelligent Nepal Stock Exchange (NEPSE) analytics and trading research platform designed for market data collection, historical data analysis, floorsheet intelligence, broker analysis, technical indicators, market signals, portfolio insights, and data-driven decision support.

## Project Identity

| Field | Value |
|-------|-------|
| **Project Name** | ARTHAVED NEPSE |
| **Full Form** | Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange |
| **Purpose** | NEPSE analytics, trading research, market data collection, floorsheet intelligence, broker analysis |
| **Platform** | Next.js 16 + React 19 + Tailwind CSS (Frontend), FastAPI + PostgreSQL (Backend) |
| **Localhost URL** | http://localhost:3000 |

## Getting Started

### Prerequisites

- **Node.js** LTS (v18+)
- **npm** (comes with Node.js)
- **Python** 3.11+ (for backend pipeline)
- **PostgreSQL** (for database)
- **Git** (for version control)

### Frontend Setup

```bash
# Navigate to the project directory
cd C:\Users\Think\Documents\Default Project\nepse-data\nepse-data-main

# Install dependencies
npm install

# Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

### Backend Setup (Python FastAPI Pipeline)

```bash
# Navigate to the pipeline directory
cd nepse-pipeline

# Install Python dependencies
pip install -r requirements.txt

# Initialize the database
python -m db.models

# Run the FastAPI server
uvicorn api.main:app --reload
```

The backend API will run on `http://localhost:8000` by default.

## Architecture

```
NEPSE Website → Playwright Scraper → Cleaner/Validator → PostgreSQL → FastAPI API → Next.js Frontend
```

### Frontend (`src/app/`)
- `/dashboard` — Market overview, NEPSE index, gainers/losers
- `/broker-analysis` — Broker-wise trading analysis
- `/stock-wise` — Stock-wise data
- `/market` — Market details
- `/portfolio` — Portfolio insights
- `/watchlist` — Watchlist management
- `/login`, `/signup` — Authentication
- And 40+ additional pages for technical indicators, signals, order flow, etc.

### Backend (`nepse-pipeline/`)
- `api/main.py` — FastAPI routes (`/floorsheet/{date}`, `/search`, `/health`, `/status/{date}`)
- `db/models.py` — SQLAlchemy models (`FloorsheetTrade`, `ScrapeLog`, `SearchCache`)
- `scraper/nepse_scraper.py` — NEPSE floorsheet scraper (Playwright)
- `scraper/sharehub_broker_adapter.py` — ShareHub broker data adapter
- `pipeline/cleaner.py` — Rule-based data validation
- `pipeline/ai_validator.py` — AI validation (Claude API, opt-in)
- `pipeline/change_detector.py` — Daily change detection
- `api/scheduler.py` — APScheduler for automated scraping during market hours

## Project Structure

```
ARTHAVED NEPSE/
├── nepse-data-main/              # Main project directory
│   ├── src/                      # Next.js frontend source
│   │   ├── app/                  # App router pages & API routes
│   │   ├── components/           # Reusable UI components
│   │   └── lib/                  # Helper libraries
│   ├── nepse-pipeline/           # Python backend pipeline
│   │   ├── api/                  # FastAPI application
│   │   ├── db/                   # Database models & schema
│   │   ├── pipeline/             # Data cleaning & validation
│   │   └── scraper/              # Web scrapers
│   ├── public/                   # Static assets & data
│   │   └── data/                 # JSON data files
│   ├── package.json              # Node.js dependencies
│   ├── requirements.txt          # Python dependencies
│   ├── next.config.ts            # Next.js configuration
│   ├── tsconfig.json             # TypeScript configuration
│   └── README.md                 # This file
```

## Key Features

- ✅ Real-time NEPSE market data
- ✅ Floorsheet intelligence & broker analysis
- ✅ Technical indicators (RSI, MACD, etc.)
- ✅ Market signals (breakout, accumulation, distribution)
- ✅ Portfolio and watchlist management
- ✅ Historical data archival
- ✅ Automated daily data collection
- ✅ Data validation & quality scoring

## Documentation

See the documentation files in the project root for detailed implementation guides:
- `DEPLOY_NOW.md` — Deployment guide
- `DASHBOARD_QUICK_START.md` — Dashboard quick start
- `NEPSE_PIPELINE_SETUP.md` — Backend pipeline setup
- `SUPABASE_SETUP.md` — Supabase setup
- `TURSO_SETUP.md` — Turso database setup

## License

Private project — ARTHAVED NEPSE

---

**Official Project Identity:** ARTHAVED NEPSE — Advanced Computing & Trading Intelligence Optimization Network for Nepal Stock Exchange