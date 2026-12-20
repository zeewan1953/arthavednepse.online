/* Arthaved Nepse brand mark.
   Assets live in /public: arthaved-nepse-mark.webp (mark only) and
   arthaved-nepse-logo.webp (full lockup with wordmark). */
export function Logo({
  size = 32,
  variant = "medium",
  className = "",
}: {
  size?: number;
  variant?: "icon" | "medium" | "full";
  className?: string;
}) {
  const textSize = variant === "icon" ? Math.round(size * 0.45) : variant === "medium" ? Math.round(size * 0.42) : Math.round(size * 0.5);
  const tagSize = Math.max(7, Math.round(textSize * 0.6));

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} style={{ height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/arthaved-nepse-mark.webp"
        alt="Arthaved Nepse"
        height={size}
        style={{ height: size, width: "auto", filter: "drop-shadow(0 1px 4px rgba(0,0,0,0.35))" }}
        className="shrink-0"
      />
      {variant !== "icon" && (
        <span className="inline-flex flex-col justify-center gap-0.5 leading-none">
          <span className="font-extrabold tracking-tight leading-none" style={{ fontSize: textSize }}>
            <span style={{ color: "#0f6b2f" }}>ARTHAVED</span> <span style={{ color: "#1d4ed8" }}>NEPSE</span>
          </span>
          <span className="hidden font-medium tracking-tight leading-none sm:block" style={{ fontSize: tagSize, color: "#64748B" }}>
            Provided by Zeewan Gadtaula
          </span>
        </span>
      )}
    </span>
  );
}
