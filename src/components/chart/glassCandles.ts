/**
 * Flat candlestick renderer for lightweight-charts v5.
 *
 * Draws each candle with one solid colour. No gradient, shadow or
 * highlight. Prices and colours are the same stored OHLC values —
 * only the drawing is flat. Nothing is faked or estimated.
 */
import type {
  CustomData,
  CustomSeriesOptions,
  CustomConflationContext,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  SeriesPartialOptions,
  Time,
} from "lightweight-charts";

// lightweight-charts uses fancy-canvas internally; its canvas target type
// is not re-exported. Use a local structural type for the draw target.
type CanvasTarget = {
  useBitmapCoordinateSpace<T>(f: (scope: {
    context: CanvasRenderingContext2D;
    mediaSize: { width: number; height: number };
    bitmapSize: { width: number; height: number };
    horizontalPixelRatio: number;
    verticalPixelRatio: number;
  }) => T): T;
};

export type GlassCandleData = CustomData<Time> & {
  open: number;
  high: number;
  low: number;
  close: number;
};

export type GlassCandleOptions = CustomSeriesOptions & {
  upColor: string;
  downColor: string;
  dark: boolean;
};

const FALLBACK: GlassCandleOptions = {
  upColor: "#087A50",
  downColor: "#C62828",
  dark: false,
  color: "#087A50",
  visible: true,
  lastValueVisible: true,
  title: "",
  priceLineVisible: true,
  priceLineWidth: 1,
  priceLineColor: "",
  priceLineStyle: 3,
  hitTestTolerance: 6,
  priceFormat: { type: "price", precision: 2, minMove: 0.01 },
  priceScaleId: "right",
} as unknown as GlassCandleOptions;


class GlassRenderer implements ICustomSeriesPaneRenderer {
  private items: PaneRendererCustomData<Time, GlassCandleData>["bars"] = [];
  private opts: GlassCandleOptions = FALLBACK;
  private spacing = 8;
  private visibleRange: { from: number; to: number } | null = null;

  update(data: PaneRendererCustomData<Time, GlassCandleData>, options: GlassCandleOptions): void {
    this.items = data.bars;
    this.opts = { ...FALLBACK, ...options };
    this.spacing = Math.max(2, (data.barSpacing || 8) * (data.conflationFactor || 1));
    this.visibleRange = data.visibleRange ? { from: data.visibleRange.from, to: data.visibleRange.to } : null;
  }

  draw(target: CanvasTarget, priceConverter: PriceToCoordinateConverter): void {
    if (!this.items.length) return;
    const { upColor, downColor } = this.opts;
    /* The library passes conflated items: outside a narrow view several
       real bars merge into one item whose originalData has no open/close.
       Draw only complete finite candles. */
    const visible = this.items.filter((b) => {
      if (!Number.isFinite(b.x)) return false;
      const d = b.originalData as Partial<GlassCandleData> | undefined;
      return !!d && Number.isFinite(d.open) && Number.isFinite(d.high) && Number.isFinite(d.low) && Number.isFinite(d.close);
    });
    if (!visible.length) return;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: dpr, verticalPixelRatio: vDpr }) => {
      ctx.save();
      ctx.lineCap = "round";
      for (const bar of visible) {
        if (!Number.isFinite(bar.x)) continue;
        const d = bar.originalData;
        if (!d || !Number.isFinite(d.open) || !Number.isFinite(d.close) || !Number.isFinite(d.high) || !Number.isFinite(d.low)) continue;
        const up = d.close >= d.open;
        const base = up ? upColor : downColor;

        const x = bar.x * dpr;
        const spacing = this.spacing * dpr;
        const w = Math.max(2 * dpr, spacing * 0.68);
        const half = w / 2;
        const _yH = priceConverter(d.high); const _yL = priceConverter(d.low); const _yO = priceConverter(d.open); const _yC = priceConverter(d.close);
        if (_yH == null || _yL == null || _yO == null || _yC == null) continue;
        if (!Number.isFinite(_yH) || !Number.isFinite(_yL) || !Number.isFinite(_yO) || !Number.isFinite(_yC)) continue;
        const yH = _yH * vDpr;
        const yL = _yL * vDpr;
        const yO = _yO * vDpr;
        const yC = _yC * vDpr;
        let yT = Math.min(yO, yC);
        let yB = Math.max(yO, yC);
        if (yB - yT < 2 * vDpr) { const mid = (yT + yB) / 2; yT = mid - vDpr; yB = mid + vDpr; }

        // Wick: flat, solid, same colour as the body.
        ctx.strokeStyle = base;
        ctx.lineWidth = Math.max(1 * dpr, Math.round(0.14 * w));
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.stroke();

        // Body: one flat solid colour. No gradient, shadow or shine.
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = base;
        ctx.fillRect(x - half, yT, w, yB - yT);
      }
      ctx.restore();
    });
  }
}

export function glassCandlePaneView(): ICustomSeriesPaneView<Time, GlassCandleData, GlassCandleOptions> {
  const renderer = new GlassRenderer();
  return {
    renderer: () => renderer,
    update: (data, options) => renderer.update(data, options),
    priceValueBuilder: (row) => [row.high, row.low, row.close],
    isWhitespace: (data): data is { time: Time } => !("open" in data && "close" in data),
    defaultOptions: () => ({ ...FALLBACK }),
    /* When several candles merge in a narrow view, keep a true merged
       candle: first open, highest high, lowest low, last close. */
    conflationReducer: (a: CustomConflationContext<Time, GlassCandleData>, b: CustomConflationContext<Time, GlassCandleData>): GlassCandleData => {
      const d1 = a.data; const d2 = b.data;
      return {
        time: d1.time,
        open: d1.open,
        high: Math.max(d1.high, d2.high),
        low: Math.min(d1.low, d2.low),
        close: d2.close,
        color: d2.color ?? d1.color,
      };
    },
  };
}

export type GlassCandleStyleOptions = Partial<GlassCandleOptions>;
export type GlassSeriesPartialOptions = SeriesPartialOptions<GlassCandleOptions>;
