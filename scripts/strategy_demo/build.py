"""Build docs/demo/index.html (the standalone story page) and docs/talk/index.html (the 5-minute presentation page) from engine.js, story.html and grid.json.

grid.json (the latency sweep shown on the page) comes from sweep.js:
    node scripts/strategy_demo/sweep.js > scripts/strategy_demo/grid.json
The replay is generated order flow; every NVDA and TSLA figure on the page is an
aggregate April result already published in docs/results.md. No market data is read.
"""
from pathlib import Path

here = Path(__file__).parent
engine = (here / "engine.js").read_text().replace(
    'if (typeof module !== "undefined") module.exports = { makeMarket, Strategy, scoreFills, midAt, Book };', "")
grid = (here / "grid.json").read_text()
for src, folder in [("story.html", "demo"), ("talk.html", "talk")]:
    html = (here / src).read_text().replace("/*ENGINE*/", engine).replace("/*GRID*/null", grid)
    out = here.parent.parent / "docs" / folder / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(html)
    print(f"wrote {out} ({len(html):,} bytes)")
