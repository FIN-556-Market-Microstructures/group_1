"""Build docs/assets/strategy-demo.html from engine.js, app.html and grid.json.

grid.json (the latency sweep shown on the page) comes from sweep.js:
    node scripts/strategy_demo/sweep.js > scripts/strategy_demo/grid.json
Everything is generated; no market data is read.
"""
from pathlib import Path

here = Path(__file__).parent
engine = (here / "engine.js").read_text().replace(
    'if (typeof module !== "undefined") module.exports = { makeMarket, Strategy, scoreFills, midAt, Book };', "")
html = (here / "app.html").read_text().replace("/*ENGINE*/", engine).replace("/*GRID*/null", (here / "grid.json").read_text())
out = here.parent.parent / "docs" / "assets" / "strategy-demo.html"
out.write_text(html)
print(f"wrote {out} ({len(html):,} bytes)")
