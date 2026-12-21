/* The supplied Arthaved NEPSE Market wordmark and its chart emblem. */
export function Logo({ size = 32, variant = "medium", className = "" }: {
  size?: number; variant?: "icon" | "medium" | "full"; className?: string;
}) {
  const icon = variant === "icon";
  return <span className={"inline-flex shrink-0 items-center " + className}>
    <img src={icon ? "/arthaved-nepse-mark.webp" : "/arthaved-nepse-market-logo.webp"}
      alt="Arthaved NEPSE Market" height={size}
      style={{ height: size, width: "auto", maxWidth: icon ? size * 1.35 : size * 4.1, objectFit: "contain",
        background: "#f4f8ff", borderRadius: Math.max(4, Math.round(size * .15)), padding: Math.max(2, Math.round(size * .08)) }} />
  </span>;
}
