// Synthetic order-book market and a market-making strategy with explicit latency.
// Everything here is generated: no exchange data is used or shown.
"use strict";

function rng(seed) {                      // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const expo = (r, mean) => -Math.log(1 - r()) * mean;
const lot = (r, lo, hi) => 100 * Math.round((lo + r() * (hi - lo)) / 100);

// ---------------------------------------------------------------- market
// Book: price (integer cents) -> resting shares, per side. Events are the
// messages a trader would see: add, cancel, trade (which side was hit).
class Book {
  constructor(bid) {
    this.bids = new Map(); this.asks = new Map();
    for (let i = 0; i < 6; i++) { this.bids.set(bid - i, 0); this.asks.set(bid + 1 + i, 0); }
  }
  bestBid() { let b = -Infinity; for (const [p, s] of this.bids) if (s > 0 && p > b) b = p; return b; }
  bestAsk() { let a = Infinity; for (const [p, s] of this.asks) if (s > 0 && p < a) a = p; return a; }
  side(s) { return s === "B" ? this.bids : this.asks; }
  size(s, p) { return this.side(s).get(p) || 0; }
  add(s, p, q) { const m = this.side(s); m.set(p, (m.get(p) || 0) + q); }
  take(s, p, q) { const m = this.side(s); const v = Math.max(0, (m.get(p) || 0) - q); m.set(p, v); }
  prune() {
    const bb = this.bestBid(), ba = this.bestAsk();
    for (const p of [...this.bids.keys()]) if (p < bb - 8) this.bids.delete(p);
    for (const p of [...this.asks.keys()]) if (p > ba + 8) this.asks.delete(p);
  }
  snapshot(levels = 5) {
    const bb = this.bestBid(), ba = this.bestAsk(), bids = [], asks = [];
    for (let i = 0; i < levels; i++) { bids.push([bb - i, this.size("B", bb - i)]); asks.push([ba + i, this.size("A", ba + i)]); }
    return { bb, ba, bids, asks };
  }
}

function makeMarket(seed, durationUs) {
  const r = rng(seed);
  const start = 11000;                        // $110.00 bid
  const book = new Book(start);
  const ev = [];
  for (let i = 0; i < 6; i++) {
    const qb = lot(r, 1200, 3500 + 400 * i), qa = lot(r, 1200, 3500 + 400 * i);
    book.add("B", start - i, qb); ev.push({ t: 0, type: "add", side: "B", price: start - i, size: qb });
    book.add("A", start + 1 + i, qa); ev.push({ t: 0, type: "add", side: "A", price: start + 1 + i, size: qa });
  }
  let t = 0, nextSweep = expo(r, 4000), sweep = null, refill = null, lastMove = 0;
  const push = (type, side, price, size, extra) => {
    if (type === "add") {
      if (side === "B" && price >= book.bestAsk()) return;     // never cross the book
      if (side === "A" && price <= book.bestBid()) return;
      book.add(side, price, size);
    } else book.take(side, price, size);
    ev.push({ t: Math.round(t), type, side, price, size, ...(extra || {}) });
  };
  while (t < durationUs) {
    const bb = book.bestBid(), ba = book.bestAsk();
    const qb = book.size("B", bb), qa = book.size("A", ba);
    const qi = (qb - qa) / Math.max(1, qb + qa);

    // a pending improvement after the spread opened (someone joins inside)
    if (refill && t >= refill.t) { push("add", refill.side, refill.price, refill.size); refill = null; continue; }

    if (sweep) {                               // burst of market orders against one side
      t += expo(r, 45);
      const side = sweep.side, p = side === "A" ? ba : bb, q = book.size(side, p);
      const take = Math.min(q, lot(r, 200, 900));
      if (q > 0) push("trade", side, p, Math.max(100, take), { aggressor: side === "A" ? "buy" : "sell" });
      if (r() < 0.35 && book.size(side, p) > 0) push("cancel", side, p, Math.min(book.size(side, p), lot(r, 100, 400)));
      if (book.size(side, p) === 0) {          // level gone: price moves
        if (side === "A" && book.size("A", ba + 1) === 0) push("add", "A", ba + 1, lot(r, 300, 900));
        if (side === "B" && book.size("B", bb - 1) === 0) push("add", "B", bb - 1, lot(r, 300, 900));
        refill = { t: t + 30 + expo(r, 120), side: side === "A" ? "B" : "A", price: p, size: lot(r, 300, 1200) };
        lastMove = side === "A" ? 1 : -1;
        sweep = null; nextSweep = t + expo(r, 4000);
      } else if (--sweep.left <= 0) { sweep = null; nextSweep = t + expo(r, 4000); }
      continue;
    }
    if (t >= nextSweep) {                     // informed burst: direction leans on the imbalance
      // more resting bids than asks (qi > 0): the ask is likelier to be swept
      const lean = Math.max(0.05, Math.min(0.95, 0.5 + 0.35 * qi + 0.12 * lastMove));
      sweep = { side: r() < lean ? "A" : "B", left: 25 };
      continue;
    }
    t += expo(r, 140);                         // background flow
    const u = r(), side = r() < 0.5 ? "B" : "A", best = side === "B" ? bb : ba, q = side === "B" ? qb : qa;
    const depth = r() < 0.65 ? 0 : 1 + Math.floor(r() * 4), p = side === "B" ? best - depth : best + depth;
    if (u < 0.48) push("add", side, p, lot(r, 100, q < 1200 && depth === 0 ? 900 : 400));
    else if (u < 0.95) { const s = book.size(side, p); if (s > 100) push("cancel", side, p, Math.min(s - 100, lot(r, 100, 400))); }
    else {
      const thin = qa < qb ? "A" : "B", hit = r() < 0.6 ? thin : (thin === "A" ? "B" : "A");
      const hp = hit === "A" ? ba : bb, hs = book.size(hit, hp);
      if (hs > 100) push("trade", hit, hp, Math.min(hs - 100, 100), { aggressor: hit === "A" ? "buy" : "sell" });
    }

  }
  return ev;
}

// ---------------------------------------------------------------- strategy
// Quote 100 shares at the best bid and ask. Every decision is based on what
// we have seen, and reaches the exchange `latency` microseconds after the
// market event that triggered it. Fills follow the queue rules of the
// project's simulator: join at the back, move up as orders ahead trade or
// cancel, fill when it is our turn or when the price trades through us.
const SIZE = 100, MAXPOS = 500, REBATE = 0.2;

class Strategy {
  constructor(events, { latency = 272, signal = false, threshold = 0.72 } = {}) {
    this.ev = events; this.L = latency; this.signal = signal; this.thr = threshold;
    this.book = new Book(11000); this.book.bids.clear(); this.book.asks.clear();
    this.i = 0; this.t = 0; this.pos = 0;
    this.orders = { B: null, A: null };           // live orders at the exchange
    this.pending = [];                             // actions in flight: {at, kind, side, price}
    this.fills = []; this.actions = [];            // for the clocks view
    this.mid = []; this.lastMid = null; this.pUp = 0.5;
    this.want = { B: null, A: null };              // what we last asked for
  }
  qi() {
    const bb = this.book.bestBid(), ba = this.book.bestAsk();
    const qb = this.book.size("B", bb), qa = this.book.size("A", ba);
    return (qb - qa) / Math.max(1, qb + qa);
  }
  nextTime() {
    const te = this.i < this.ev.length ? this.ev[this.i].t : Infinity;
    const tp = this.pending.length ? this.pending[0].at : Infinity;
    return Math.min(te, tp);
  }
  done() { return this.i >= this.ev.length && !this.pending.length; }
  schedule(a) { this.pending.push(a); this.pending.sort((x, y) => x.at - y.at); this.actions.push(a); }

  step() {
    const te = this.i < this.ev.length ? this.ev[this.i].t : Infinity;
    if (this.pending.length && this.pending[0].at <= te) { this.arrive(this.pending.shift()); return; }
    if (this.i >= this.ev.length) return;
    const e = this.ev[this.i++]; this.t = e.t;
    this.applyMarket(e);
    const bb = this.book.bestBid(), ba = this.book.bestAsk();
    if (isFinite(bb) && isFinite(ba)) {
      const m = (bb + ba) / 2;
      if (m !== this.lastMid) { this.mid.push([e.t, m]); this.lastMid = m; }
      this.pUp = 1 / (1 + Math.exp(-3.2 * this.qi()));
      this.decide(e, bb, ba);
    }
    return e;
  }

  applyMarket(e) {
    const b = this.book;
    if (e.type === "add") b.add(e.side, e.price, e.size); else b.take(e.side, e.price, e.size);
    for (const s of ["B", "A"]) {
      const o = this.orders[s]; if (!o) continue;
      if (e.side === s && e.price === o.price) {
        if (e.type === "trade") {
          const used = Math.min(o.ahead, e.size); o.ahead -= used;
          const rest = e.size - used;
          if (o.ahead === 0 && rest > 0) this.fill(s, Math.min(rest, o.left), e.t, "queue");
        } else if (e.type === "cancel" && o.ahead > 0) {
          const others = b.size(s, o.price) + e.size;
          o.ahead = Math.max(0, Math.round(o.ahead - e.size * o.ahead / Math.max(o.ahead, others)));
        }
      }
      // trade-through: the market traded beyond our price
      const o2 = this.orders[s]; if (!o2) continue;
      const through = s === "B"
        ? (e.type === "trade" && e.side === "B" && e.price < o2.price) || b.bestAsk() <= o2.price
        : (e.type === "trade" && e.side === "A" && e.price > o2.price) || b.bestBid() >= o2.price;
      if (through) this.fill(s, o2.left, e.t, "through");
    }
  }

  fill(s, q, t, how) {
    const o = this.orders[s]; if (!o || q <= 0) return;
    o.left -= q; this.pos += s === "B" ? q : -q;
    const bb = this.book.bestBid(), ba = this.book.bestAsk();
    this.fills.push({ t, side: s, price: o.price, size: q, how, midAt: this.lastMid ?? (bb + ba) / 2 });
    if (o.left <= 0) this.orders[s] = null;
  }

  decide(e, bb, ba) {
    for (const s of ["B", "A"]) {
      let target = s === "B" ? bb : ba;
      const room = s === "B" ? this.pos + SIZE <= MAXPOS : this.pos - SIZE >= -MAXPOS;
      let pulled = false;
      if (this.signal) {
        if (s === "A" && this.pUp > this.thr) pulled = true;
        if (s === "B" && this.pUp < 1 - this.thr) pulled = true;
      }
      if (!room || pulled) target = null;
      if (target === this.want[s]) continue;
      const why = pulled ? "pull" : target === null ? "limit" : "reprice";
      if (this.want[s] !== null) this.schedule({ at: e.t + this.L, sent: e.t, kind: "cancel", side: s, price: this.want[s], why });
      if (target !== null) this.schedule({ at: e.t + this.L, sent: e.t, kind: "new", side: s, price: target, why });
      this.want[s] = target;
    }
  }

  arrive(a) {
    this.t = a.at;
    if (a.kind === "cancel") {
      const o = this.orders[a.side];
      if (o && o.price === a.price) this.orders[a.side] = null;
      a.result = o && o.price === a.price ? "cancelled" : "too late";
    } else {
      if (this.orders[a.side]) this.orders[a.side] = null;          // replace
      const ahead = this.book.size(a.side, a.price);
      this.orders[a.side] = { price: a.price, ahead, left: SIZE, since: a.at };
      a.result = "resting";
    }
  }

  runToEnd() { while (!this.done()) this.step(); return this; }
  runTo(t) { while (!this.done() && this.nextTime() <= t) this.step(); this.t = Math.max(this.t, t); return this; }
}

function midAt(mid, t) {                     // step function lookup
  let lo = 0, hi = mid.length - 1;
  if (!mid.length || t < mid[0][0]) return mid.length ? mid[0][1] : NaN;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (mid[m][0] <= t) lo = m; else hi = m - 1; }
  return mid[lo][1];
}

function scoreFills(fills, mid, horizonUs = 1e6) {
  let shares = 0, spread = 0, adverse = 0, queue = 0, through = 0;
  for (const f of fills) {
    const sg = f.side === "B" ? 1 : -1;
    const m1 = midAt(mid, f.t + horizonUs);
    f.spread = sg * (f.midAt - f.price);               // cents per share at the fill
    f.adverse = sg * (m1 - f.midAt);                    // move after the fill
    shares += f.size; spread += f.spread * f.size; adverse += f.adverse * f.size;
    if (f.how === "queue") queue += f.size; else through += f.size;
  }
  const s = Math.max(1, shares);
  return { shares, spread: spread / s, adverse: adverse / s, rebate: shares ? REBATE : 0,
           net: shares ? (spread + adverse) / s + REBATE : 0, queueShare: queue / s, throughShare: through / s };
}

if (typeof module !== "undefined") module.exports = { makeMarket, Strategy, scoreFills, midAt, Book };
