// Latency sweep for the demo page: ten synthetic 12-second sessions per setting.
const { makeMarket, Strategy, scoreFills } = require("./engine.js");
const Ls = [0, 50, 105, 272, 500, 1000], out = { plain: Ls.map(() => []), signal: Ls.map(() => []) };
for (let seed = 1; seed <= 10; seed++) {
  const ev = makeMarket(seed, 12e6);
  for (const sig of [false, true]) Ls.forEach((L, k) => {
    const s = new Strategy(ev, { latency: L, signal: sig, threshold: 0.85 }).runToEnd();
    const sc = scoreFills(s.fills, s.mid, 10000);
    out[sig ? "signal" : "plain"][k].push({ pnl: sc.net * sc.shares / 100, net: sc.net, th: sc.throughShare });
  });
}
const m = (a, k) => a.reduce((x, y) => x + y[k], 0) / a.length;
const agg = k => out[k].map(a => ({ pnl: +m(a, "pnl").toFixed(1), net: +m(a, "net").toFixed(3), th: +m(a, "th").toFixed(3) }));
console.log(JSON.stringify({ latencies: Ls, plain: agg("plain"), signal: agg("signal"), sessions: 10, seconds: 12, markoutUs: 10000 }));
