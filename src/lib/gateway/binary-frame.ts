// Compact binary frame codec for market gateway messages.
// Layout (all multi-byte values are little-endian):
//   u8  kind         0=snapshot 1=delta 2=ping 3=pong 4=hello
//   u32 sequence
//   f64 timestampMs
//   u8  sourceLen + source utf8
//   u8  tradeDateLen(0 if null) + tradeDate utf8
//   u8  lastSourceChangeAtLen(0 if null) + utf8
//   u32 entryCount
//   per entry (snapshot row OR delta update):
//     u16 symbolLen + symbol utf8
//     for snapshot row: 7 f64 (ltp pct volume value open high low) (NaN = null)
//     for delta update: u8 fieldMask, then the changed f64 values in field order
//       field order: ltp(1) pct(2) volume(4) value(8) open(16) high(32) low(64)
//
// Only the market frames use this. Everything else stays JSON.

export const FIELD_ORDER: Array<keyof {
  ltp: number | null; pct: number | null; volume: number | null; value: number | null;
  open: number | null; high: number | null; low: number | null;
}> = ["ltp", "pct", "volume", "value", "open", "high", "low"];

export const FIELD_MASK: Record<string, number> = {
  ltp: 1, pct: 2, volume: 4, value: 8, open: 16, high: 32, low: 64,
};

export type BinaryMarketFields = {
  ltp: number | null; pct: number | null; volume: number | null; value: number | null;
  open: number | null; high: number | null; low: number | null;
};

export type BinaryRow = { symbol: string; fields: BinaryMarketFields };

export type BinaryUpdate = { symbol: string; mask: number; values: number[] };

export type BinaryFrame = {
  kind: 0 | 1 | 2 | 3 | 4;
  sequence: number;
  timestampMs: number;
  source: string;
  tradeDate: string | null;
  lastSourceChangeAt: string | null;
  // kind 0: rows; kind 1: updates
  rows?: BinaryRow[];
  updates?: BinaryUpdate[];
  // kind 4 hello: extra
  helloTs?: number;
};

const enc = new TextEncoder();
const dec = new TextDecoder();

function writeStr(view: DataView, bytes: Uint8Array, offset: { v: number }, s: string | null, maxLen: number) {
  const str = s ?? "";
  const b = enc.encode(str);
  const len = Math.min(b.length, maxLen);
  if (maxLen >= 65536) {
    view.setUint32(offset.v, len, true); offset.v += 4;
  } else if (maxLen >= 256) {
    view.setUint16(offset.v, len, true); offset.v += 2;
  } else {
    view.setUint8(offset.v, len); offset.v += 1;
  }
  bytes.set(b.subarray(0, len), offset.v);
  offset.v += len;
}

function readStr(view: DataView, bytes: Uint8Array, offset: { v: number }, width: 1 | 2 | 4): string {
  let len = 0;
  if (width === 1) { len = view.getUint8(offset.v); offset.v += 1; }
  else if (width === 2) { len = view.getUint16(offset.v, true); offset.v += 2; }
  else { len = view.getUint32(offset.v, true); offset.v += 4; }
  const s = dec.decode(bytes.subarray(offset.v, offset.v + len));
  offset.v += len;
  return s;
}

export function encodeFrame(frame: BinaryFrame): ArrayBuffer {
  // First pass: size.
  const sourceBytes = enc.encode(frame.source);
  const tradeBytes = enc.encode(frame.tradeDate ?? "");
  const lscBytes = enc.encode(frame.lastSourceChangeAt ?? "");

  // rows/updates size
  let rowsSize = 4; // count
  if (frame.kind === 0 && frame.rows) {
    for (const r of frame.rows) {
      const sb = enc.encode(r.symbol);
      rowsSize += 2 + sb.length + 7 * 8;
    }
  }
  if (frame.kind === 1 && frame.updates) {
    for (const u of frame.updates) {
      const sb = enc.encode(u.symbol);
      rowsSize += 2 + sb.length + 1 + u.values.length * 8;
    }
  }

  const total =
    1 + 4 + 8 +
    1 + sourceBytes.length +
    1 + tradeBytes.length +
    1 + lscBytes.length +
    rowsSize +
    (frame.kind === 4 ? 8 : 0);

  const buf = new ArrayBuffer(total);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const o = { v: 0 };
  view.setUint8(o.v, frame.kind); o.v += 1;
  view.setUint32(o.v, frame.sequence >>> 0, true); o.v += 4;
  view.setFloat64(o.v, frame.timestampMs, true); o.v += 8;

  // source (u8 len)
  view.setUint8(o.v, Math.min(sourceBytes.length, 255)); o.v += 1;
  bytes.set(sourceBytes.subarray(0, 255), o.v); o.v += Math.min(sourceBytes.length, 255);

  // tradeDate (u8 len, 0 if null)
  const tLen = frame.tradeDate ? Math.min(tradeBytes.length, 255) : 0;
  view.setUint8(o.v, tLen); o.v += 1;
  if (tLen) { bytes.set(tradeBytes.subarray(0, tLen), o.v); o.v += tLen; }

  // lastSourceChangeAt (u8 len)
  const lLen = frame.lastSourceChangeAt ? Math.min(lscBytes.length, 255) : 0;
  view.setUint8(o.v, lLen); o.v += 1;
  if (lLen) { bytes.set(lscBytes.subarray(0, lLen), o.v); o.v += lLen; }

  if (frame.kind === 0) {
    const rows = frame.rows ?? [];
    view.setUint32(o.v, rows.length, true); o.v += 4;
    for (const r of rows) {
      const sb = enc.encode(r.symbol);
      view.setUint16(o.v, Math.min(sb.length, 65535), true); o.v += 2;
      bytes.set(sb.subarray(0, 65535), o.v); o.v += Math.min(sb.length, 65535);
      const f = r.fields;
      const vals = [f.ltp, f.pct, f.volume, f.value, f.open, f.high, f.low];
      for (const v of vals) {
        view.setFloat64(o.v, v === null ? NaN : (v as number), true); o.v += 8;
      }
    }
  } else if (frame.kind === 1) {
    const ups = frame.updates ?? [];
    view.setUint32(o.v, ups.length, true); o.v += 4;
    for (const u of ups) {
      const sb = enc.encode(u.symbol);
      view.setUint16(o.v, Math.min(sb.length, 65535), true); o.v += 2;
      bytes.set(sb.subarray(0, 65535), o.v); o.v += Math.min(sb.length, 65535);
      view.setUint8(o.v, u.mask & 0xff); o.v += 1;
      for (const v of u.values) {
        view.setFloat64(o.v, v, true); o.v += 8;
      }
    }
  } else if (frame.kind === 4) {
    view.setFloat64(o.v, frame.helloTs ?? Date.now(), true); o.v += 8;
  }
  // kinds 2,3 have no extra payload

  return buf;
}

export function decodeFrame(buf: ArrayBuffer): BinaryFrame | null {
  try {
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const o = { v: 0 };
    const kind = view.getUint8(o.v) as BinaryFrame["kind"]; o.v += 1;
    const sequence = view.getUint32(o.v, true); o.v += 4;
    const timestampMs = view.getFloat64(o.v, true); o.v += 8;

    const srcLen = view.getUint8(o.v); o.v += 1;
    const source = dec.decode(bytes.subarray(o.v, o.v + srcLen)); o.v += srcLen;

    const tLen = view.getUint8(o.v); o.v += 1;
    const tradeDate = tLen ? dec.decode(bytes.subarray(o.v, o.v + tLen)) : null; o.v += tLen;

    const lLen = view.getUint8(o.v); o.v += 1;
    const lastSourceChangeAt = lLen ? dec.decode(bytes.subarray(o.v, o.v + lLen)) : null; o.v += lLen;

    const frame: BinaryFrame = { kind, sequence, timestampMs, source, tradeDate, lastSourceChangeAt };

    if (kind === 0) {
      const count = view.getUint32(o.v, true); o.v += 4;
      const rows: BinaryRow[] = [];
      for (let i = 0; i < count; i++) {
        const slen = view.getUint16(o.v, true); o.v += 2;
        const symbol = dec.decode(bytes.subarray(o.v, o.v + slen)); o.v += slen;
        const vals: (number | null)[] = [];
        for (let j = 0; j < 7; j++) {
          const v = view.getFloat64(o.v, true); o.v += 8;
          vals.push(Number.isNaN(v) ? null : v);
        }
        rows.push({
          symbol,
          fields: {
            ltp: vals[0], pct: vals[1], volume: vals[2], value: vals[3],
            open: vals[4], high: vals[5], low: vals[6],
          },
        });
      }
      frame.rows = rows;
    } else if (kind === 1) {
      const count = view.getUint32(o.v, true); o.v += 4;
      const updates: BinaryUpdate[] = [];
      for (let i = 0; i < count; i++) {
        const slen = view.getUint16(o.v, true); o.v += 2;
        const symbol = dec.decode(bytes.subarray(o.v, o.v + slen)); o.v += slen;
        const mask = view.getUint8(o.v); o.v += 1;
        const nVals = [1,2,4,8,16,32,64].filter((m) => mask & m).length;
        const values: number[] = [];
        for (let j = 0; j < nVals; j++) {
          values.push(view.getFloat64(o.v, true)); o.v += 8;
        }
        updates.push({ symbol, mask, values });
      }
      frame.updates = updates;
    } else if (kind === 4) {
      frame.helloTs = view.getFloat64(o.v, true); o.v += 8;
    }

    return frame;
  } catch {
    return null;
  }
}

export function binaryFrameToMarketMessage(frame: BinaryFrame): {
  event: string;
  data: unknown;
} | null {
  if (frame.kind === 2) return { event: "ping", data: { ts: frame.timestampMs } };
  if (frame.kind === 3) return { event: "pong", data: { ts: frame.timestampMs } };
  if (frame.kind === 4) return { event: "hello", data: { ts: frame.helloTs ?? frame.timestampMs, protocol: 1 } };
  if (frame.kind === 0) {
    const rows: Record<string, BinaryMarketFields> = {};
    for (const r of frame.rows ?? []) rows[r.symbol] = r.fields;
    return {
      event: "market_snapshot",
      data: {
        type: "market_snapshot",
        sequence: frame.sequence,
        timestamp: new Date(frame.timestampMs).toISOString(),
        source: frame.source,
        tradeDate: frame.tradeDate,
        lastSourceChangeAt: frame.lastSourceChangeAt,
        rows,
      },
    };
  }
  if (frame.kind === 1) {
    const updates = (frame.updates ?? []).map((u) => ({
      symbol: u.symbol,
      changes: maskToFields(u.mask, u.values),
    }));
    return {
      event: "market_delta",
      data: {
        type: "market_delta",
        sequence: frame.sequence,
        timestamp: new Date(frame.timestampMs).toISOString(),
        source: frame.source,
        tradeDate: frame.tradeDate,
        lastSourceChangeAt: frame.lastSourceChangeAt,
        updates,
      },
    };
  }
  return null;
}

export function maskToFields(mask: number, values: number[]): Partial<BinaryMarketFields> {
  const out: Partial<BinaryMarketFields> = {};
  const fields = FIELD_ORDER;
  const masks = [1, 2, 4, 8, 16, 32, 64];
  let vi = 0;
  for (let i = 0; i < fields.length; i++) {
    if (mask & masks[i]) {
      out[fields[i]] = values[vi++];
    }
  }
  return out;
}
