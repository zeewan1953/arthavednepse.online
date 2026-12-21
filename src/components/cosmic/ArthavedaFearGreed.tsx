"use client";
import { useLiveSummary } from "./LiveMarketProvider";
import styles from "./cosmic.module.css";

const bands = [
  { end: 0.25, color: "#f05c76" },
  { end: 0.45, color: "#ff9651" },
  { end: 0.56, color: "#f2c65e" },
  { end: 0.75, color: "#38cfbb" },
  { end: 1, color: "#36d995" },
];
function point(t: number) {
  return { x: 120 - 91 * Math.cos(Math.PI * t), y: 109 - 91 * Math.sin(Math.PI * t) };
}
function arc(a: number, b: number) {
  const p = point(a), q = point(b);
  return "M " + p.x + " " + p.y + " A 91 91 0 0 1 " + q.x + " " + q.y;
}
export default function ArthavedaFearGreed() {
  const { summary, stale } = useLiveSummary();
  const raw = summary?.fearGreed;
  const score = typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : null;
  const label = score === null ? "Unavailable" : score <= 24 ? "Extreme Fear" : score <= 44 ? "Fear" : score <= 55 ? "Neutral" : score <= 74 ? "Greed" : "Extreme Greed";
  const color = score === null ? "#a6b2c9" : score <= 24 ? bands[0].color : score <= 44 ? bands[1].color : score <= 55 ? bands[2].color : score <= 74 ? bands[3].color : bands[4].color;
  const marker = score === null ? null : point(score / 100);
  const change = summary?.change, pct = summary?.changePct;
  const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
  let start = 0;
  return (
    <section className={styles.sentimentCard} aria-label="Fear and Greed intelligence">
      <div className={styles.cardHeading}>
        <div><span className={styles.cardEyebrow}>ARTHAVEDA INTELLIGENCE</span><h3>Fear &amp; Greed</h3></div>
        <span className={styles.sentimentBadge} style={{ color, borderColor: color + "66", background: color + "18" }}>{label}</span>
      </div>
      <div className={styles.sentimentGauge}>
        <svg viewBox="0 0 240 137" role="img" aria-label={"Fear and Greed score " + (score === null ? "unavailable" : Math.round(score) + " out of 100, " + label)}>
          {bands.map((band, i) => {
            const a = start; start = band.end;
            return <path key={band.color} d={arc(a + (i ? 0.009 : 0), band.end - (i < bands.length - 1 ? 0.009 : 0))} stroke={band.color} strokeWidth="13" strokeLinecap="round" fill="none" />;
          })}
          {marker && <g><circle cx={marker.x} cy={marker.y} r="9" fill="#111b30" stroke="#fff" strokeWidth="2.5" /><circle cx={marker.x} cy={marker.y} r="4" fill={color} /></g>}
          <text x="120" y="88" textAnchor="middle" fill={color} className={styles.gaugeNumber}>{score === null ? "—" : Math.round(score)}</text>
          <text x="120" y="105" textAnchor="middle" className={styles.gaugeCaption}>SCORE / 100</text>
          <text x="28" y="133" textAnchor="start" className={styles.gaugeCaption}>FEAR</text>
          <text x="212" y="133" textAnchor="end" className={styles.gaugeCaption}>GREED</text>
        </svg>
      </div>
      <div className={styles.sentimentStats}>
        <div><span>Market trend</span><strong>{summary?.trend ?? "—"}</strong></div>
        <div><span>Index today</span><strong className={typeof change === "number" && change !== 0 ? change > 0 ? styles.positive : styles.negative : undefined}>{typeof change === "number" ? signed(change) + (typeof pct === "number" ? " (" + signed(pct) + "%)" : "") : "—"}</strong></div>
      </div>
      {stale && <p className={styles.dataNote}>Showing the last available snapshot.</p>}
    </section>
  );
}
