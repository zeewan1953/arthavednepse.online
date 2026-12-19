"use client";
import { useEffect, useState } from "react";
import { useLiveSummary } from "./LiveMarketProvider";
import styles from "./cosmic.module.css";

type Summary = {
  nepseIndex?: number;
  change?: number;
  changePct?: number;
  trend?: string;
  fearGreed?: number | null;
  fearGreedLabel?: string;
};

const num = (n: unknown, dp = 2) =>
  typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp })
    : "—";

function sentimentLabel(score: number | null | undefined): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "—";
  if (score <= 44) return "FEAR";
  if (score <= 55) return "NEUTRAL";
  return "GREED";
}

function sentimentColor(score: number | null | undefined): string {
  if (typeof score !== "number") return "#9ca8c5";
  if (score <= 44) return "#ef4444";
  if (score <= 55) return "#eab308";
  return "#22c55e";
}

export default function ArthavedaFearGreed() {
  const { summary: liveSummary, ok: liveOk } = useLiveSummary();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (liveSummary) { setSummary(liveSummary as Summary); setOk(liveOk); }
    else { setOk(liveOk); }
  }, [liveSummary, liveOk]);

  const s = summary;
  const score = s?.fearGreed;
  const hasScore = typeof score === "number" && Number.isFinite(score);
  const pct = hasScore ? Math.max(0, Math.min(100, score as number)) / 100 : 0;
  const sentiment = hasScore ? sentimentLabel(score) : "—";
  const sColor = sentimentColor(hasScore ? (score as number) : null);

  const trend = s?.trend;
  const isBullish = trend === "Bullish" || (trend !== "Bearish" && (s?.changePct ?? 0) >= 0);
  const biasLabel = !ok || !s ? "—" : isBullish ? "BULLISH" : "BEARISH";
  const biasColor = isBullish ? "#22c55e" : "#ef4444";

  const change = s?.change;
  const changePct = s?.changePct;
  const todayStr =
    typeof change === "number"
      ? `${change >= 0 ? "+" : ""}${num(change, 2)}${typeof changePct === "number" ? ` (${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%)` : ""}`
      : "—";

  // Semicircle gauge geometry
  const W = 200;
  const H = 118;
  const cx = W / 2;
  const cy = H - 18;
  const R = 74;
  const stroke = 12;
  // needle angle: 0 score -> left (PI), 100 -> right (0). rotation from up (90deg): 90 - pct*180
  const needleRot = 90 - pct * 180;

  return (
    <div className={styles.fgRoot}>
      <div className={styles.fgTitle}>ARTHAVEDA FEAR &amp; GREED INTELLIGENCE</div>
      <div className={styles.fgBody}>
        <div className={styles.fgGaugeWrap}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className={styles.fgSvg}
            role="img"
            aria-label={`Fear and Greed score ${hasScore ? Math.round(score as number) : "unavailable"}`}
          >
            <defs>
              <linearGradient id="fgArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#7f1d1d" />
                <stop offset="25%" stopColor="#ffffff" />
                <stop offset="50%" stopColor="#a16207" />
                <stop offset="75%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#14532d" />
              </linearGradient>
              <radialGradient id="fgMetal" cx="50%" cy="40%" r="60%">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="60%" stopColor="#475569" />
                <stop offset="100%" stopColor="#0f172a" />
              </radialGradient>
              <filter id="fgGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Metallic bezel */}
            <path
              d={`M ${cx - R - stroke / 2} ${cy} A ${R + stroke / 2} ${R + stroke / 2} 0 0 1 ${cx + R + stroke / 2} ${cy}`}
              fill="none"
              stroke="url(#fgMetal)"
              strokeWidth={stroke + 4}
              strokeLinecap="round"
              opacity="0.85"
            />

            {/* Track */}
            <path
              d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`}
              fill="none"
              stroke="rgba(148,163,184,0.18)"
              strokeWidth={stroke}
              strokeLinecap="round"
            />

            {/* Colored gradient arc */}
            <path
              d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`}
              fill="none"
              stroke="url(#fgArcGrad)"
              strokeWidth={stroke}
              strokeLinecap="round"
              filter="url(#fgGlow)"
            />

            {/* Tick marks */}
            {[0, 25, 50, 75, 100].map((t) => {
              const a = Math.PI - (t / 100) * Math.PI;
              const x1 = cx + (R - stroke / 2 - 2) * Math.cos(a);
              const y1 = cy - (R - stroke / 2 - 2) * Math.sin(a);
              const x2 = cx + (R + stroke / 2 + 2) * Math.cos(a);
              const y2 = cy - (R + stroke / 2 + 2) * Math.sin(a);
              return (
                <line
                  key={t}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="rgba(226,232,240,0.5)"
                  strokeWidth={1.2}
                />
              );
            })}

            {/* Needle */}
            <g
              style={{
                transform: `rotate(${needleRot}deg)`,
                transformOrigin: `${cx}px ${cy}px`,
                transition: "transform 0.9s cubic-bezier(0.22,0.8,0.25,1)",
              }}
            >
              <polygon
                points={`${cx},${cy - R + 6} ${cx - 4},${cy + 4} ${cx + 4},${cy + 4}`}
                fill="#e2e8f0"
                stroke="#0f172a"
                strokeWidth={0.6}
              />
              <circle cx={cx} cy={cy} r={5} fill="url(#fgMetal)" stroke="#e2e8f0" strokeWidth={1} />
            </g>

            {/* Center text */}
            <text
              x={cx}
              y={cy - 34}
              textAnchor="middle"
              className={styles.fgScoreLabel}
            >
              ARTHAVEDA SCORE
            </text>
            <text
              x={cx}
              y={cy - 16}
              textAnchor="middle"
              className={styles.fgScoreValue}
              fill={hasScore ? sColor : "#9ca8c5"}
            >
              {hasScore ? Math.round(score as number) : "N/A"}
            </text>
            <text
              x={cx}
              y={cy - 2}
              textAnchor="middle"
              className={styles.fgSentiment}
              fill={sColor}
            >
              {sentiment}
            </text>
          </svg>
        </div>

        <div className={styles.fgInfo}>
          <div className={styles.fgBias} style={{ color: biasColor, textShadow: `0 0 8px ${biasColor}66` }}>
            {biasLabel}
          </div>
          <div className={styles.fgTodayLabel}>TODAY</div>
          <div className={`${styles.fgTodayValue} ${typeof change === "number" && change >= 0 ? styles.fgUp : styles.fgDown}`}>
            {todayStr}
          </div>
          {!ok && <div className={styles.fgNa}>Data unavailable</div>}
        </div>
      </div>
    </div>
  );
}
