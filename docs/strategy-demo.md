# Live demo

The live demo has its own page, outside this site's layout so it can use the full width:

**[Open the live demo →](demo/index.html){ .md-button .md-button--primary target=_blank }**

https://fin-556-market-microstructures.github.io/project_repo/demo/

It tells the project's story in ten chapters, with interactive charts:

1. **Live replay.** A market maker on a depth-of-market ladder, in slow motion. Change its latency and switch the forecast on and off.
2. **The data.** From 671 million Nasdaq messages to the order book, and the train / choose / test split.
3. **The signal.** R² by horizon and by day, accuracy by time to the next move, what the model uses.
4. **Taking liquidity.** What the forecast captures against what a round trip costs.
5. **Market making.** Markouts after fills, where each share's money goes, four versions of the quoter.
6. **Latency.** What speed is worth against what the forecast is worth.
7. **Break-even.** The rebate each version would need.
8. **Second stock.** NVDA against TSLA under the same pipeline.
9. **Tools.** pcapmbo and the Claude skill.
10. **Conclusion** and next steps.

## What is real and what is generated

- **The replay and the speed chart are synthetic.** The order flow is generated to behave like a
  large-tick stock. The real NVDA data is licensed and this site is public, so it is never shown.
- **The strategy and fill rules are the study's.** Quote 100 shares at the best bid and ask, join the
  back of each queue, fill on our turn or when the price trades through. Every decision reaches the
  exchange only after the chosen latency; 272 µs is the study's realistic setting.
- **Every NVDA and TSLA number** is an aggregate April result from [results](results.md).

Source and rebuild steps: `scripts/strategy_demo/` (`node sweep.js > grid.json`, then `python build.py`).
