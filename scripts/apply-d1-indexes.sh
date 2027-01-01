#!/usr/bin/env bash
# Apply performance indexes to D1 databases.
# Run AFTER the D1 daily read limit resets (midnight UTC).
set -e
echo "=== APP DB indexes ==="
npx wrangler d1 execute arthavednepse-production --remote --file=scripts/d1-indexes/app-indexes.sql
echo "=== CHART DB indexes ==="
npx wrangler d1 execute arthavednepse-chart-production --remote --file=scripts/d1-indexes/chart-indexes.sql
echo "=== Done ==="
