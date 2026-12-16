# Strategy replay

The market-making strategy from the study, replayed in slow motion: watch our
quotes wait in the queue, get filled, and lose the race against the market when
our cancel arrives too late. Change the trader's latency and switch the forecast
on and off to see why speed matters more than prediction.

<iframe src="../assets/strategy-demo.html" title="Strategy replay"
        style="width:100%; height:2350px; border:1px solid #e3e7ee; border-radius:10px;"></iframe>

[Open the demo in its own tab](assets/strategy-demo.html){ target=_blank }. Keyboard: space play/pause, → next fill.

## What is real and what is generated

- **The replay and the latency chart are synthetic.** The order flow is generated
  to behave like a large-tick stock (long queues, a one-tick spread most of the
  time, bursts of aggressive orders that empty a level). The real NVDA data is
  licensed and this site is public, so it is never shown here.
- **The strategy and fill rules are the study's.** Quote 100 shares at the best
  bid and ask, join the back of each queue, move up as orders ahead trade or
  cancel, fill on our turn or when the price trades through
  ([fill simulator demo](fill-demo.md)). Every decision reaches the exchange
  only after the chosen latency; 272 µs is the study's realistic setting
  (167 µs capture delay, 20 µs to decide, 85 µs to the exchange).
- **The forecast** is a logistic function of queue imbalance, the feature that
  carried most of the real model.
- **The headline figures and the "What NVDA showed" chart** are the study's
  aggregate April results ([results](results.md)).

The synthetic market runs much faster than NVDA, so fills are scored 10 ms after
they happen rather than one second. Source and rebuild steps:
`scripts/strategy_demo/` (`node sweep.js > grid.json`, then `python build.py`).
