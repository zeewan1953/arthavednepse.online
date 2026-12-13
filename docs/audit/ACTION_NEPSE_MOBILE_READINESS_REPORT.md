# ACTION NEPSE — Mobile UI Readiness Report

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## Executive Summary

The application has **basic mobile responsiveness** via CSS media queries in `globals.css`, but is **not optimized for a mobile-app-style interface**. The desktop-first layout with complex multi-column grids, dense tables, and small interactive elements requires significant adaptation for mobile.

---

## Current Mobile Implementation

### Existing Media Queries (`src/app/globals.css`)

| Breakpoint | Styles Applied |
|------------|---------------|
| `max-width: 768px` | Single column grids, smaller fonts, hidden sidebar, full-width buttons, horizontal scroll for tables, tighter padding |
| `max-width: 480px` | Even tighter spacing, smaller fonts, hidden non-essential elements |

### Mobile-Specific CSS Classes

| Class | Purpose |
|-------|---------|
| `.hidden-xs` | Hide element on extra-small screens |
| `ba-grid-container` | Responsive grid (auto-fit → 1fr on mobile) |
| `ba-stats-grid-compact` | Compact stats grid |
| `ba-broker-map-grid-compact` | Ultra-compact broker map (65px min) |
| `ba-zero-sum-grid-compact` | Compact zero-sum cards |

### Viewport Configuration

```typescript
// next.config.ts / layout.tsx
viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}
```
**Note:** `userScalable: false` disables pinch-to-zoom, which may be an accessibility concern on mobile.

---

## Page-by-Page Mobile Readiness

### ✅ Mobile-Friendly Pages

| Page | Route | Mobile Status | Notes |
|------|-------|--------------|-------|
| Dashboard | `/dashboard` | ✅ Good | Responsive grid, ticker scrolls horizontally, cards stack |
| Live Market | `/market` | ✅ Good | MarketPanel component adapts |
| Watchlist | `/watchlist` | ✅ Good | Grid layout stacks, search panel full width |
| News | `/news` | ✅ Good | List-based layout works well |
| Portfolio | `/portfolio` | ⚠️ Fair | Tables need horizontal scroll, forms stack |
| Stock Detail | `/stock/[symbol]` | ⚠️ Fair | Dense content, charts may be small |
| Chart | `/chart` | ✅ Good | Full-screen chart layout |
| IPO | `/ipo` | ✅ Good | Form-based layout |
| Paper Trading | `/paper-trading` | ⚠️ Fair | Complex tables need horizontal scroll |

### ⚠️ Pages Needing Mobile Improvements

| Page | Route | Issues |
|------|-------|--------|
| Broker Analysis | `/broker-analysis` | 6-tab layout, dense tables, broker map with tiny cards |
| Floorsheet | `/floorsheet` | Complex grid, zero-sum tables, popup modals |
| Indicators | `/indicators` | Matrix layout may be cramped |
| Fundamental | `/fundamental` | Large data tables |
| Sectors | `/sectors` | Heatmap tiles may be too small |
| Signals Performance | `/signals/performance` | Sparkline charts may be small |
| Alerts | `/alerts` | Complex configuration forms |
| Algo/Strategy | `/algo` | Strategy configuration UI |
| Order Flow | `/orderflow` | Flow visualization |
| Holding | `/holding` | Holding tables |
| Login/Signup | `/login`, `/signup` | Forms may need larger touch targets |

### ❌ Pages Not Verified for Mobile

These pages exist in code but were not fully inspected for mobile:
- `/algo` (Strategy)
- `/alerts` (Alerts)
- `/orderflow` (Order Flow)
- `/holding` (Holding)
- `/broker` (Broker)

---

## Component Mobile Readiness

| Component | File | Mobile Status | Notes |
|-----------|------|--------------|-------|
| AppHeader | `AppHeader.tsx` | ⚠️ Fair | Navigation wraps, ticker scrolls, but dense |
| MarketPanel | `MarketPanel.tsx` | ✅ Good | Designed for responsive use |
| LiveChart | `LiveChart.tsx` | ✅ Good | Chart container is responsive |
| TradingViewChart | `TradingViewChart.tsx` | ⚠️ Fair | May need touch interaction |
| StockSearchPopup | `StockSearchPopup.tsx` | ✅ Good | Popup modal |
| NotificationBell | `NotificationBell.tsx` | ✅ Good | Small touch target |
| ProfessionalBrokerTable | `ProfessionalBrokerTable.tsx` | ❌ Poor | Dense table, needs horizontal scroll |
| BrokerTableWithChart | `BrokerTableWithChart.tsx` | ❌ Poor | Table + chart combo |
| AdvancedBrokerChart | `AdvancedBrokerChart.tsx` | ⚠️ Fair | Chart may be small |
| SummaryBar | `SummaryBar.tsx` | ✅ Good | Simple bar |

---

## Specific Mobile Issues Identified

### 1. Dense Data Tables

**Affected Pages:** `/broker-analysis`, `/floorsheet`, `/portfolio`, `/fundamental`

**Issue:** Tables with 10+ columns do not fit on mobile screens. Current solution is `overflow-x: auto` horizontal scroll, which is poor UX on mobile.

**Affected Components:**
- Stock Wise Table (13 columns)
- Broker Wise table
- Portfolio holdings table
- Zero-sum detection table

### 2. Tiny Interactive Elements

**Affected Components:** Broker map cards (65px width), stat cards, navigation buttons

**Issue:** Touch targets smaller than 44px (Apple HIG) or 48px (Material Design). Broker map cards on compact view are 65px wide with 7-9px text.

### 3. Complex Multi-Tab Layouts

**Affected Pages:** `/broker-analysis` (6 tabs), `/dashboard` (multiple panels)

**Issue:** Tab navigation with time-range pills and sub-tabs creates crowded header on mobile.

### 4. Modal/Popup Interactions

**Affected Components:** Broker popup, stock search, notification dropdown

**Issue:** Fixed-position overlays may not handle mobile viewport correctly (keyboard overlap, scroll locking).

### 5. Chart Responsiveness

**Affected Components:** `LiveChart`, `TradingViewChart`, sparklines

**Issue:** Chart containers have fixed or min-width constraints that may cause overflow on narrow screens.

---

## Reusable Components for Mobile-First UI

The following components can be **reused as-is** or with minimal adaptation in a mobile-first UI:

| Component | File | Reusability | Notes |
|-----------|------|------------|-------|
| Logo | `Logo.tsx` | ✅ High | Simple SVG, scales well |
| MarketPanel | `MarketPanel.tsx` | ✅ High | Already responsive |
| LiveChart | `LiveChart.tsx` | ✅ High | Responsive container |
| StockSearchPopup | `StockSearchPopup.tsx` | ✅ High | Modal pattern works on mobile |
| NotificationBell | `NotificationBell.tsx` | ✅ High | Small but functional |
| SummaryBar | `SummaryBar.tsx` | ✅ High | Simple bar |
| Stat Card | (inline in globals.css) | ✅ High | `.ba-stat-card-compact` |
| Broker Map Card | (inline in globals.css) | ⚠️ Medium | Too small (65px), needs redesign |
| Signal Card | (inline in broker-analysis) | ✅ High | Compact info cards |
| Donut Chart | `Portfolio.tsx` (inline) | ✅ High | SVG, scales well |
| Ticker | `AppHeader.tsx` (inline) | ✅ Good | Horizontal scroll works |

---

## Mobile UI Conversion Recommendations (For Phase 2)

| Area | Recommendation |
|------|---------------|
| Navigation | Bottom tab bar (5-6 icons) instead of top nav |
| Tables | Convert to card-based lists on mobile |
| Broker Map | Larger touch targets, scrollable horizontal list |
| Charts | Full-screen modal on tap |
| Forms | Stacked inputs with larger touch targets (48px+) |
| Modals | Bottom sheets instead of centered modals |
| Ticker | Marquee scroll at top or bottom |
| Watchlist | Swipeable cards, pull-to-refresh |
| Portfolio | Bottom sheet for adding holdings |

---

## Pages Requiring Mobile UI Improvements (Count)

| Priority | Pages | Count |
|----------|-------|-------|
| High | `/broker-analysis`, `/floorsheet` | 2 |
| Medium | `/portfolio`, `/stock/[symbol]`, `/fundamental`, `/indicators` | 4 |
| Low | `/chart`, `/paper-trading`, `/watchlist`, `/dashboard` | 4 |
| **Total needing work** | | **10** |

---

**ACTION NEPSE — Mobile UI Readiness Report Complete.**  
Basic responsive CSS exists but mobile-app-style UI requires significant work  
No source files were modified.