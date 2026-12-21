"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";

/** Shared dropdown surface. Portal + fixed positioning + viewport flip + closing animation. */
export function Dropdown({
  open,
  onClose,
  anchorRef,
  children,
  width = 320,
  align = "left",
  maxHeight,
  className = "",
  role = "menu",
  ariaLabel,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  width?: number;
  align?: "left" | "right";
  maxHeight?: number;
  className?: string;
  role?: string;
  ariaLabel?: string;
}) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number; up: boolean }>({ top: 0, left: 0, maxH: 480, up: false });

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      const t = setTimeout(() => { setMounted(false); setClosing(false); }, 130);
      return () => clearTimeout(t);
    }
  }, [open, mounted]);

  const place = useCallback(() => {
    const a = anchorRef.current;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(width, vw - 16);
    let left = align === "right" ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, vw - w - 8));
    const below = vh - r.bottom - 8;
    const above = r.top - 8;
    const wanted = maxHeight ?? Math.min(560, Math.max(below, above));
    const up = below < Math.min(260, wanted) && above > below;
    const maxH = Math.max(160, Math.min(wanted, up ? above : below));
    const top = up ? Math.max(8, r.top - 4 - maxH) : r.bottom + 4;
    setPos({ top, left, maxH, up });
  }, [anchorRef, width, align, maxHeight]);

  useLayoutEffect(() => {
    if (!mounted) return;
    place();
    const onWin = () => place();
    window.addEventListener("resize", onWin);
    window.addEventListener("scroll", onWin, true);
    return () => { window.removeEventListener("resize", onWin); window.removeEventListener("scroll", onWin, true); };
  }, [mounted, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); anchorRef.current?.focus?.(); }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, onClose, anchorRef]);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      style={{ position: "fixed", top: pos.top, left: pos.left, width: Math.min(width, (typeof window !== "undefined" ? window.innerWidth : width) - 16), maxHeight: pos.maxH, zIndex: 90 }}
      className={`ax-panel chart-toolbar overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface text-foreground shadow-[0_10px_32px_rgba(15,23,42,0.14)] ${closing ? "ax-out" : "ax-in"} ${className}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Centered modal dialog with animation, Escape close and scrollable body. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 620,
  icon,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  icon?: string;
}) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) { setMounted(true); setClosing(false); }
    else if (mounted) {
      setClosing(true);
      const t = setTimeout(() => { setMounted(false); setClosing(false); }, 150);
      return () => clearTimeout(t);
    }
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => panelRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab" && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className={`fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/35 p-0 sm:items-center sm:p-4 ${closing ? "ax-fade-out" : "ax-fade-in"}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ maxWidth: width }}
        className={`chart-toolbar flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-surface text-foreground shadow-2xl outline-none sm:rounded-2xl ${closing ? "ax-dialog-out" : "ax-dialog-in"}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon && <span className="mt-0.5 text-[#2962ff]"><Icon name={icon} size={18} /></span>}
            <div className="min-w-0">
              <h2 className="text-sm font-black text-foreground">{title}</h2>
              {subtitle && <p className="mt-0.5 text-[11px] text-muted">{subtitle}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted transition-colors hover:bg-black/5 hover:text-foreground">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-2 px-4 py-2.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function TBtn({
  icon, label, title, onClick, active, disabled, badge, className = "", buttonRef, children, ariaHasPopup,
}: {
  icon?: string;
  label?: string;
  title: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  badge?: string | number;
  className?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
  ariaHasPopup?: boolean;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      aria-haspopup={ariaHasPopup}
      disabled={disabled}
      onClick={onClick}
      className={`chart-toolbar-btn flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-bold transition-colors ${active ? "bg-[#e8f0ff] text-[#2962ff]" : "text-foreground hover:bg-black/5"} disabled:cursor-not-allowed disabled:opacity-35 ${className}`}
    >
      {icon && <Icon name={icon} size={16} />}
      {label && <span className="hidden md:inline">{label}</span>}
      {children}
      {badge != null && badge !== "" && badge !== 0 && (
        <span className="rounded bg-[#2962ff] px-1 text-[9px] font-bold leading-4 text-white">{badge}</span>
      )}
    </button>
  );
}

export function Toggle({ checked, onChange, label, note, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center justify-between gap-3 py-2 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-foreground">{label}</span>
        {note && <span className="block text-[10px] text-muted">{note}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${checked ? "bg-[#2962ff]" : "bg-gray-300"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-150 ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </button>
    </label>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="mb-1 block font-bold text-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10px] text-muted">{hint}</span>}
    </label>
  );
}

export const inputCls = "w-full rounded-md border border-border bg-white px-2.5 py-1.5 text-xs text-foreground outline-none transition-colors focus:border-[#2962ff] disabled:opacity-50";

export function MenuRow({
  children, onClick, active, disabled, danger, icon, title,
}: {
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  icon?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${active ? "bg-[#e8f0ff] font-bold text-[#2962ff]" : danger ? "text-foreground hover:bg-red-50 hover:text-[#e60000]" : "text-foreground hover:bg-black/[0.04]"}`}
    >
      {icon && <Icon name={icon} size={14} className="shrink-0" />}
      <span className="min-w-0 flex-1">{children}</span>
      {active && <Icon name="check" size={13} className="shrink-0 text-[#2962ff]" />}
    </button>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "ok"; children: ReactNode }) {
  const cls = tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-blue-200 bg-blue-50 text-blue-900";
  return <div className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${cls}`}>{children}</div>;
}
