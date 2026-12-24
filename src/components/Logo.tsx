/* The supplied Arthaved NEPSE Market wordmark and its chart emblem. */
export function Logo({ size = 32, variant = "medium", className = "" }: {
  size?: number; variant?: "icon" | "medium" | "full"; className?: string;
}) {
  const icon = variant === "icon";
  const maxW = icon ? Math.round(size * 1.35) : variant === "full" ? Math.round(size * 4.4) : Math.round(size * 4.0);
  return (
    <span className={`shrink-0 items-center ${className || "inline-flex"}`}>
      <img
        src={icon ? "/arthaved-nepse-mark.webp" : "/arthaved-nepse-market-logo.webp"}
        alt="ARTHAVED NEPSE"
        height={size}
        style={{
          height: size,
          width: "auto",
          maxWidth: maxW,
          objectFit: "contain",
          background: "#FFFFFF",
          borderRadius: Math.max(4, Math.round(size * 0.14)),
          padding: Math.max(1, Math.round(size * 0.04)),
        }}
      />
    </span>
  );
}
