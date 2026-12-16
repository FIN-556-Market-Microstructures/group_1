# Predictable, but Not Tradable

### Order Flow Imbalance and Millisecond Price Prediction in NVIDIA, Apple and Tesla

**FIN 556 Market Microstructures, Group Project**
Devminda Abeynayake, Mustafa Waqar, Parker Boyce and Lanting Li
University of Illinois Urbana-Champaign, December 2026

---

## Abstract

Can the flow of orders into a stock's order book tell us where its price is going in the next few milliseconds, and can that knowledge be turned into money? We rebuilt NVIDIA's full Nasdaq order book from 671 million exchange messages over 61 trading days in early 2025, and asked the question twice: first as forecasters, then as traders.

As forecasters, the answer is yes. A gradient-boosted model explains about 2% of the mid-price change 10 milliseconds ahead and calls the direction of the next price move correctly 64% of the time, on every test day, with probabilities that can be taken at face value. The single most useful number is the imbalance between the queues at the best bid and ask.

As traders, the answer is no. Crossing the spread on the forecasts loses money on every test day, and would lose even if trading were free, because the predicted moves are about a tenth of the cost of trading. Posting quotes instead earns the spread but gives it all back to traders who know more. A queue-by-queue fill simulator, exact against the rebuilt book on 63,918 of 63,918 checks, shows where the money goes. Working backwards, we show what it would take to break even, and find that for a market maker in this stock speed matters far more than the forecast: reacting at every book event and removing delays move the result by thousands of dollars a day, while the best signal adds $167.

We then reran the entire study on Apple and Tesla. The answer is the same, and it gets clearer as the spread gets wider: the forecasts are about as good on every stock, and trading on them loses more, even with no delay at all.

Along the way we built two reusable tools: **pcapmbo**, an open-source library that turns raw Nasdaq network captures into standard order-book events, and a **Claude skill** that carries our tools and lessons to anyone testing a trading idea on order-book data.

---

## Contents

1. [The question](#1-the-question)
2. [From raw messages to an order book](#2-from-raw-messages-to-an-order-book)
3. [Does order flow predict the next move?](#3-does-order-flow-predict-the-next-move)
4. [Can it be traded?](#4-can-it-be-traded)
5. [What would it take?](#5-what-would-it-take)
6. [Does it hold for other stocks?](#6-does-it-hold-for-other-stocks)
7. [What it means](#7-what-it-means)
8. [What we built along the way](#8-what-we-built-along-the-way)
9. [Conclusion](#9-conclusion)
10. [Appendix: methods, reproducibility, tools and AI assistance](#appendix)

---

## 1. The question

Every trade on an exchange starts as an order in a queue. Buyers line up at the best bid, sellers at the best ask, and the price in between, the *mid-price*, moves when one of those queues runs out. If buyers are arriving faster than sellers, or the queue of sellers is visibly thinner, it seems natural that the price should tick up next. This idea has a name, *order flow imbalance* (OFI), and a well-known result behind it: Cont, Kukanov and Stoikov (2014) showed that OFI explains a large share of the price change *over the same interval*.

Explaining a price move after the fact is not the same as predicting the next one, and predicting the next one is not the same as profiting from it. This project asks both questions for one of the most traded stocks in the world, NVIDIA (NVDA), using every message Nasdaq published about it:

1. **Can order flow predict the mid-price over the next few milliseconds to seconds?**
2. **If so, does that edge survive the real costs of trading:** the bid–ask spread, exchange fees and rebates, latency, and the queue in front of a posted order?

> **The short answer.** Prediction works, modestly and very consistently. Trading on it does not: the forecasts are worth a fraction of a cent per share, while trading costs one to three cents. For a market maker, how fast you react matters far more than how well you predict. The same holds for Apple and Tesla.

The rest of the report follows the order in which we found things out: the data (Section 2), the forecasts (Section 3), the attempts to trade them (Section 4), what it would take to make money (Section 5), whether it all holds for other stocks (Section 6), and what it means (Section 7). Section 8 describes the two tools we built along the way and released for others to use.

---

## 2. From raw messages to an order book

**The data.** Nasdaq's TotalView-ITCH 5.0 feed reports every event in the order book: each new order, each cancellation, each execution, each time an order is replaced, with a nanosecond timestamp. We worked with the course's captures of this feed for 61 trading days, 3 February to 30 April 2025. That window includes an unusual week: the tariff selloff of 7–10 April, when activity ran at up to 3.6 times its normal level.

```mermaid
flowchart LR
    A["Nasdaq ITCH captures<br/>61 days"] --> B["C++ parser<br/>16x faster than Python"]
    B --> C["Order book rebuilt<br/>top 5 levels, every change"]
    C --> D["Features and labels<br/>OFI, queue imbalance, ..."]
    D --> E["Models<br/>linear, LightGBM, logistic"]
    E --> F["Forecasts for April<br/>trained on Feb-Mar"]
    F --> G["Fill simulator<br/>our place in every queue"]
    G --> H["Backtests<br/>cross the spread, post quotes"]
```

*The pipeline. Raw exchange messages are parsed, replayed into a full order book, and turned into features. Models trained on February and early March forecast April. The forecasts then drive trading simulations that account for queues, latency and fees.*

**Rebuilding the book.** The feed does not send the order book; it sends the changes. We replayed all 671 million NVDA messages to reconstruct the top five price levels on each side after every change, about 6.5 million book states per day. The data turned out to be remarkably clean: no gaps in the feed, no orders with missing information, and never a crossed book (a best bid above the best ask), which would signal a reconstruction error. One fact mattered later: our capture machine saw each message about 167 µs after the exchange stamped it. That delay is part of any realistic trading simulation.

| The data at a glance (NVDA) | |
|---|---|
| Trading days | 61 (3 Feb – 30 Apr 2025) |
| Exchange messages | 671 million |
| Trades | 29.3 million |
| Order book states (top 5 levels) | ≈ 6.5 million per day |
| Feed gaps, missing sides, crossed books | 0 |
| Trades against hidden orders (aggressor unknown) | ≈ 20% |
| Delay from exchange to our capture | ≈ 167 µs |

**What we measured.** At each observation we computed 38 features from the book and the trades, using only information available at that moment. The main ones:

- **Order flow imbalance** at each of the five price levels, summed over the last 10 ms, 100 ms, 1 s and 5 s: net buying pressure from orders arriving, cancelling and executing (Cont et al., 2014).
- **Queue imbalance**: how lopsided the best bid and ask queues are, (q_bid − q_ask) / (q_bid + q_ask). When the ask queue is much thinner, it is more likely to run out first, which moves the price up (Gould and Bonart, 2016; Stoikov, 2018).
- The spread, signed trading volume, how busy the book is, recent volatility, and the time of day.

The labels we predict are the change in the mid-price over the next 10 ms to 5 s and, separately, the direction of the next change in the mid-price, whenever it comes.

**A fair test.** Nothing was ever shuffled. Whole days were split in time order: we trained on 3 February – 14 March, used 17–31 March to choose settings, and tested once, at the very end, on all of April. Every number in this report about April comes from that single, untouched test.

---

## 3. Does order flow predict the next move?

**Explaining is easy, predicting is hard.** As Cont et al. (2014) found, order flow imbalance explains the price move over the *same* second very well: 30% of the variation using the best level alone, 44% using all five. But that is hindsight. Using the past to predict the *next* move is far harder, and on its own, order flow imbalance explains less than half a percent of it.

**Combining the features helps, and nonlinearity helps more.** A linear regression on all 38 features explains 1.2% of the mid-price change 10 ms ahead in April. A gradient-boosted tree model, LightGBM (Ke et al., 2017), given exactly the same features, explains 2.1% and calls the direction of 68% of moves correctly. These numbers look small, but most mid-price changes over 10 ms are exactly zero (92% of them for NVDA), and an R² of 1–2% at this horizon is large by the standards of single-stock prediction. The edge fades quickly: by one second it has mostly gone, and by five seconds nothing is left.

![R² by horizon](report/figures/r2_by_horizon.png)

*Share of the April mid-price change each model explains, by forecast horizon. The gap between the two models is the value of letting features interact.*

**It is not luck.** A forecast that is slightly better on average could still be a fluke of a few volatile days. Three checks rule that out. LightGBM beats the linear model on *every one* of the 21 test days at 10 ms, including the tariff selloff. A Diebold–Mariano test (Diebold and Mariano, 1995) with Newey–West standard errors (Newey and West, 1987), which allow for the overlap between consecutive forecasts, gives t-statistics between 7 and 52 at every horizon up to one second. And a bootstrap over whole days puts the gain's 95% interval well clear of zero. The edge is strongest when the spread is one tick and the market is calm, and weakest in the first half hour of trading.

![Daily R²](report/figures/daily_r2.png)

*R² at 10 ms for each April trading day. The shaded days are the tariff selloff, when forecasting got harder for both models but the ranking never changed.*

**What the models actually use.** The strongest single predictor is not order flow but queue imbalance. Order flow imbalance adds information only over the last 10 ms, and longer windows add nothing once queue imbalance is known. The nonlinear model's advantage comes from interactions: the same imbalance means more in a quiet market than in a busy one.

![Feature importance](report/figures/importance.png)

*Which features LightGBM relies on most to forecast the direction of the next move.*

**Asking a better question: which way, and when?** The regression forecasts above are sampled every 100 ms, and most of those moments are quiet. Trading decisions, though, happen when the book changes. So we asked a sharper question at every book event: *what is the probability that the next move in the mid-price is up?* Queue imbalance alone gets 61.6% right, in line with the literature for large-tick stocks (Gould and Bonart, 2016); LightGBM reaches 63.8%, and each step up in model complexity is significant on all 21 days. Better still, the probabilities are calibrated: when the model says 70%, the price goes up about 70% of the time.

| Model (NVDA, April, at book events) | Accuracy | Log-loss skill | AUC | Days above 50% |
|---|---:|---:|---:|---:|
| Always the training share of up moves | 50.3% | 0.0% | 0.500 | 14 / 21 |
| Queue imbalance alone (logistic) | 61.6% | 5.2% | 0.654 | 21 / 21 |
| All 38 features (logistic) | 62.1% | 6.0% | 0.665 | 21 / 21 |
| All 38 features (LightGBM) | **63.8%** | **8.8%** | **0.693** | 21 / 21 |

*Log-loss skill is the share of a no-skill forecast's error that the model removes.*

![Direction model](report/figures/direction.png)

*Left: when the model says p, the price goes up a share p of the time. Right: but the accuracy depends heavily on how soon the next move comes. It is high for moves less than a millisecond away and close to a coin flip for moves more than a second away.*

There is a catch, and it shapes everything that follows. The forecasts are most accurate for moves that come almost immediately. The model's top 1% most confident calls are right 95% of the time, but the median time until those moves is essentially zero: they describe moves already under way within a burst of messages. A trader who sees the data 167 µs late and needs another 100 µs to act cannot use most of them.

> **Prediction: yes, modestly.** The forecasts are real, significant on every test day, and well calibrated. They are also small, short-lived, and most confident about moves that are nearly over. Queue imbalance, not order flow, does most of the work.

---

## 4. Can it be traded?

A forecast is only worth what it earns after costs. We tested the two ways a trader can act on one, each time following the same rules: decide no earlier than the moment we could have seen the data plus a 20 µs reaction time; send orders that take another 85 µs to reach the exchange; pay $0.003 per share to take liquidity and receive $0.002 per share for posted orders that fill; trade 100 shares; end every day flat. Every setting was chosen on March with models that had never seen it, then run once on April.

### 4.1 Crossing the spread

The direct approach: when the forecast is strong, buy at the ask (or sell at the bid), and close the position by crossing back a few milliseconds later. This pays the spread twice and the fee twice. Across every horizon, every model and every confidence threshold, 630 model-days in all, *not one* made money. The figure below shows why: the move the forecast captures is a few tenths of a cent, while the round trip costs 2–3.5 cents. Strong forecasts tend to come when the market is volatile and the spread is wide, so the moments the model likes most are exactly when trading is most expensive. Even perfect foresight loses money at 10 ms on its top tenth of moves, because most moves at that horizon are half a tick, smaller than the cost of getting in and out.

![Taker costs](report/figures/taker_costs.png)

*For the best setting at each horizon: the move the forecast captured, the cost of the round trip, and what perfect foresight would have captured at the same moments.*

### 4.2 Posting quotes, and who fills them

The other approach is to be the one who *earns* the spread: post a bid and an ask and wait for someone to trade against them. Whether a posted order fills depends on its place in the queue, so we built a fill simulator that tracks our order through every real message at its price. We join the back of the queue, move up as orders ahead of us trade or cancel, and fill when our turn comes or when the price trades through us. Checked against the independently rebuilt book on 32 days, it matched the queue in front of us in 63,918 of 63,918 cases. An interactive demonstration is on the [project website](https://fin-556-market-microstructures.github.io/project_repo/fill-demo/).

The simulator shows the core problem of market making, *adverse selection* (Glosten and Milgrom, 1985). A quote earns about a third of a cent against the mid-price at the moment it fills. Within 100 ms the price has moved against it by more, on every one of the 32 days. The traders who hit our quotes tend to know something. Half of all fills happen because the price is moving straight through our quote, and those earn almost nothing and lose the most.

![Markouts](report/figures/markouts.png)

*Value of a filled quote over time: the mid-price minus our price, in our favour if positive. Almost all of the damage happens within 100 ms, and it does not come back.*

**Quoting all day, with and without the signal.** A market maker quoting both sides of NVDA all day, re-deciding every 100 ms, lost $15,400 per April day, 0.29¢ on each of 5.2 million shares. The natural fix is to use the forecast: when it says the price is about to rise, withdraw the ask, which is the quote about to be picked off. This cut the daily loss by a third, but only because it traded less. Per share, it was no better. Measured at equal volume, the gain was −$285 per day for the linear model and +$57 for LightGBM, neither distinguishable from zero.

### 4.3 Quoting at the speed of the book

The forecasts are most accurate right after book events, and a 100 ms decision cycle cannot use that. So we rebuilt the quoting strategy to re-decide at book events, using the calibrated direction probabilities from Section 3. Three results stand out.

1. **Reacting at book events helps a lot, even with no signal.** Repricing quotes as soon as the book moves leaves fewer stale quotes to be picked off. The loss per share nearly halves, from 0.29¢ to 0.16¢, on more volume. The waterfall below shows where each share's money goes.
2. **The signal finally has a measurable value, but a tiny one.** Withdrawing a quote on the model's 1% most confident calls adds $167 per day at equal volume (t = 4.0, better on 18 of 21 days). It also beats a control that pulls quotes with the same pattern at random times. But that is about 1% of the daily loss. At wider settings the signal cannot tell bad fills from good ones: pulling quotes half the time avoids 53% of the toxic fills but also loses 52% of the good ones.
3. **Most of the confident calls come too late.** 86% of the model's withdrawals are about moves less than 0.3 ms away, and they are 99% right, but our cancel reaches the exchange about 0.27 ms after the event. Most of what the model knows is already happening before we can act.

![Waterfall](report/figures/waterfall.png)

*Quoting both sides of NVDA at book events, without a signal, per share filled (April average, 8.3 million shares and $13,000 lost per day). The spread earned at the fill is wiped out by the price moving against us; the rebate does not make up the difference.*

| Quoting strategy (NVDA, April) | Net per day | Shares per day | Net per share | Break-even rebate |
|---|---:|---:|---:|---:|
| Decide every 100 ms, no signal | −$15,368 | 5.24M | −0.29¢ | 0.49¢ |
| Decide at book events, no signal | −$12,956 | 8.26M | −0.16¢ | 0.36¢ |
|   + LightGBM direction signal | −$12,690 | 8.20M | −0.15¢ | 0.35¢ |
|   no delay at all (not tradable) | −$7,295 | 8.12M | −0.09¢ | 0.29¢ |

*Quoting both sides, 100 shares per side, inventory capped at ±500 shares. Every strategy loses on every April day at the $0.002 rebate.*

> **Trading: no.** Taking liquidity cannot pay at any horizon. Posting liquidity earns the spread but loses more to better-informed traders, within 100 ms. Reacting at book events cuts the loss sharply; adding the forecast barely moves it.

---

## 5. What would it take?

A strategy that loses money is more useful if we know how far it is from breaking even. So instead of asking "how much does it lose?", we solved for the conditions under which each strategy would break even.

**Taking liquidity is not close.** For every model setting the break-even fee is *negative*: the strategies would lose money even if trading were free, because the spread alone costs 5 to 24 times the move captured. With the same move sizes, the linear model would need to call 91% of moves correctly instead of 55%. And trading on the next mid-price move alone, the very thing the direction model predicts, can never pay: a single move is worth half a cent, while the cheapest round trip costs 1.6 cents. Even a forecast that was always right would fall short.

**Market making is closer, and the gap is about speed.** For a quoting strategy, the relevant lever is the exchange rebate on filled shares. Deciding every 100 ms needs a rebate of 0.49¢ per share; deciding at book events, 0.36¢; the forecast shaves that to 0.35¢. The highest rebate we tested is 0.32¢. Only a quoter with no delay at all, sitting at the exchange, would clear it: at that rebate it would earn about $2,400 a day.

![Break-even rebate](report/figures/breakeven.png)

*The rebate per filled share each quoting strategy would need to break even, against the rebate we used and the highest one we tested.*

**The bar for a forecast.** The losing fills are the ones where the price moves through our quote. Fills that come from patiently reaching the front of the queue roughly break even at the top rebate. A forecast that could make quoting pay at that rebate would have to avoid 97–99% of the fills where the price moves through us while keeping every other fill. The best signal avoids 1%.

The figure below puts the levers side by side. Each bar is the improvement in a market maker's daily result from one change. Everything that makes the strategy faster is worth thousands of dollars a day. The best forecast we could build is worth $167.

![Speed vs prediction](report/figures/levers.png)

*Improvement in the daily P&L of a quoting strategy from better prediction versus more speed (April averages). The forecast's value is measured at equal volume; the speed changes compare the same strategy with different reaction times.*

---

## 6. Does it hold for other stocks?

Everything so far comes from one stock. To see which findings are general and which are NVIDIA's, we reran the entire study on two more stocks, Apple (AAPL) and Tesla (TSLA), from the raw captures to the last backtest: the same 61 days, the same split, the same features, the same model settings to choose from and the same trading rules. The pipeline does this for any Nasdaq stock with one command (`scripts/run_stock.py`), saving each finished step so a long run can resume.

**Three kinds of market.** All three stocks are heavily traded, but they sit at different points on the tick-size range. NVDA's spread is one cent at 63.5% of April book events; AAPL's at 11.2%; TSLA's, with its much higher share price, at only 1.3%. The data for the two new stocks was as clean as NVDA's: no unknown orders, crossed books, missing files or sequence gaps on any of the 61 days, and the same 167 µs capture delay. AAPL produced 263 million messages over the period and TSLA 350 million (NVDA: 671 million). Hidden-order trades were about a fifth for NVDA and AAPL, and a third for TSLA.

![Three stocks](report/figures/stocks.png)

*NVDA, AAPL and TSLA side by side (April test month). Top: the stocks range from mostly one-cent spreads (NVDA) to almost never (TSLA), and the wider the spread, the more posted fills come from the price running through the quote. Middle: the direction forecasts are about as good on every stock. Bottom: the rebate needed to break even when quoting rises steadily with the spread; only NVDA with no delay gets under the highest rebate tested.*

| Headline (April test) | NVDA | AAPL | TSLA |
|---|---:|---:|---:|
| Book events at a 1-cent spread | 63.5% | 11.2% | 1.3% |
| Median time to the next mid move | 10.9 ms | 4.9 ms | 13.8 ms |
| LightGBM R² at 10 ms / 100 ms | 2.09% / 1.82% | 0.83% / 1.25% | 1.66% / 2.84% |
| Days LightGBM beats linear (10 ms) | 21 / 21 | 21 / 21 | 21 / 21 |
| Next-move direction: queue imbalance alone | 61.6% | 58.7% | 59.0% |
| Next-move direction: LightGBM | 63.8% | 63.1% | 67.3% |
| Crossing the spread: best share of costs covered | 14.4% | 17.6% | 28.4% |
| Posting: fills by trade-through | 51.3% | 63.9% | 75.7% |
| Posting: markout 100 ms after the fill | −0.42¢ | −0.67¢ | −0.69¢ |
| Quoting at book events, no signal: net per day | −$12,956 | −$12,129 | −$21,840 |
| Quoting at book events, no signal: net per share | −0.16¢ | −0.59¢ | −1.17¢ |
| Rebate needed to break even (book events) | 0.36¢ | 0.79¢ | 1.37¢ |
| … with no delay at all | 0.29¢ | 0.63¢ | 1.17¢ |
| LightGBM signal value in quoting, equal volume | +$167/day (t 4.0) | +$198/day (t 2.0) | +$309/day (t 0.5) |

**The forecasts carry over.** On every stock LightGBM beats the linear model on all 21 April days, and it calls the direction of the next move 63–67% of the time. Queue imbalance on its own is weaker when the spread is wider (58.7% for AAPL and 59.0% for TSLA, against 61.6% for NVDA): with a wide spread, the queue at the best price running out tells less about where the mid goes next, because new orders can arrive inside the spread. The full model makes up for it, and for TSLA it does better than for NVDA, with more skill in its probabilities (log-loss skill 12.8% against 8.8%). AAPL is the hardest to forecast on a clock (R² 0.8% at 10 ms), probably because its price moves fastest: the median time to its next move is under 5 ms.

**Trading loses everywhere, and more as the spread widens.** No setting that crosses the spread breaks even on any stock; even on TSLA the forecasts cover at best 28% of the cost. Posting earns more at the moment of the fill where the spread is wider, but more of those fills come from the price running through the quote (51% → 64% → 76%), and the fill is worse off 100 ms later. Quoting both sides at book events loses on all three stocks, and the loss per share rises in step with the spread: 0.16¢, 0.59¢ and 1.17¢.

**The forecast's value in quoting stays small.** At equal volume, the signal is worth +$167 a day for NVDA (clearly significant), +$198 for AAPL (borderline, t = 2.0) and +$309 for TSLA (not distinguishable from zero). In each case that is 1–2% of the daily loss.

**Speed is enough only for NVDA.** For NVDA, a quoter with no delay at all would clear the top rebate. For AAPL it would need 0.63¢, about twice the highest rebate we tested, and for TSLA 1.17¢, about 3.7 times. One caution: our quoter always joins the best bid and ask. In a stock with a wide spread, a real market maker would also choose *where* inside the spread to quote, a decision our strategy does not make.

> **Three stocks: same answer, more clearly as the spread widens.** The forecasts generalize: about as good on every stock, on every test day. Trading on them does not: the wider the spread, the more often posted quotes are picked off, and for AAPL and TSLA neither the forecast nor speed closes the gap.

---

## 7. What it means

**Predictable is not the same as tradable.** The forecasts in this project are real: significant on every test day, robust across market conditions and across three stocks, and calibrated. They are also economically small. A direction call that is right two times out of three is worth a fraction of the spread, because most moves are one tick or less. This is the central lesson, and it is easy to miss if a study stops at the R², as much of the forecasting literature does.

**The information arrives with the move.** The most confident forecasts describe moves that are already under way, a fraction of a millisecond before they complete. That is why a 100 ms strategy could not use them, and why even an event-driven strategy, a quarter of a millisecond behind the exchange, captures only a sliver. In this market, information about the next tick is short-lived and goes first to whoever is fastest.

**For a market maker, speed and rebate tier beat forecasting.** Reacting at book events and cutting delay moved the outcome by thousands of dollars a day; the forecast moved it by $167. This is consistent with the view of market making as a business of managing adverse selection and inventory, where being early to reprice matters most (Cartea, Jaimungal and Penalva, 2015). For wider-spread stocks like AAPL and TSLA, even speed is not enough: a market maker there also has to choose where to quote.

**Limitations.**

- Three stocks and one test month, which includes an unusual week. All three are heavily traded large caps, and none is a large-tick, low-priced stock, where queues are longest.
- Our orders are small (100 shares) and assumed not to change anyone else's behaviour. Larger orders would face market impact.
- The fill simulator places us at the back of the queue and cannot see hidden orders. About a fifth of NVDA's and AAPL's trades, and a third of TSLA's, involve hidden liquidity.
- Fees and rebates are standard schedule levels. A large market maker may pay less and earn more.
- The event-time strategy decided at every tenth book event, not every event.

**What we would do next.**

- **More stocks.** The whole pipeline runs for any Nasdaq ticker with one resumable command. A large-tick, low-priced stock, where queue imbalance should be most informative, would complete the range.
- **Choosing where to quote.** For wide-spread stocks, let the quoter improve on the best price or step back, instead of always joining the best bid and ask.
- **Latency as the question.** A finer study of how fast is fast enough.
- **Decisions at every book event.** Retrain the models at full event resolution.

---

## 8. What we built along the way

The findings above rest on a good deal of infrastructure. Two pieces of it are useful beyond this project, so we packaged them for others: an open-source library that turns raw exchange network captures into standard order-book events, and an AI assistant skill that carries our tools and lessons to any order-book dataset.

### 8.1 pcapmbo: from raw network captures to order-book events

**The problem.** The data we were given is not a tidy file of exchange messages. It is a recording of the network traffic itself: packet captures, compressed and split into 10-minute files, with every packet wrapped in Ethernet, IP and UDP headers and Nasdaq's MoldUDP64 sequencing. Most open order-book tools start one step later, from ITCH files the exchange or a vendor has already cleaned up. Our course parsers solved this for the project, but their output was a project-specific CSV.

**The library.** [pcapmbo](https://github.com/FIN-556-Market-Microstructures/pcapmbo) is the team's open-source answer: a Rust core with a Python API, released under the Apache-2.0 licence (version 0.1, alpha). One call streams a capture into analysis-ready records:

- **Raw captures in.** It reads plain or compressed pcap files and unwraps the network layers. It follows MoldUDP64 sequence numbers, reports any gaps, and drops the duplicate packets sent on Nasdaq's redundant feed lines. It also carries the feed session across rotated files: the bug we found in our own parser, where each new file looked like a fresh session and wiped the book.
- **The order book's memory.** It decodes all of ITCH 5.0 and tracks every resting order, so each execution, cancellation and deletion carries the side and price of the order it hit. That is exactly the information our queue simulator needs.
- **Standard events out.** Its output follows the market-by-order (MBO) schema of DBN, the open format Databento uses for this kind of data. Each record is an add, cancel, trade or fill, delivered either as Arrow record batches or as DBN files, which pandas, polars and Databento's own tools all read.
- **Both clocks.** Every record keeps the exchange timestamp and the moment the capture saw the packet. That pair is what let us measure the 167 µs feed delay this report depends on.

**Checked, and fast.** On a 10-minute capture at the open (1.1 GB compressed, 45 million messages), pcapmbo's output for NVDA, Apple and Tesla matched an independent parser on every field of all 1,618,385 rows, including the side and price taken from the order book. It found no gaps, no duplicate packets and no malformed messages. It decodes the file as fast as the C++ parser, at a fraction of the memory. Its tests never touch real market data: a generator builds synthetic captures byte by byte, covering every ITCH message type and the cases decoders tend to get wrong, such as sequence gaps, duplicate packets, session changes, truncated frames and files split mid-session. The output is checked against a reference mapper written separately in Python, and the DBN files against Databento's own decoder. Validation on full trading days is the next step.

![Parsers](report/figures/parsers.png)

*Time and memory to decode the same capture (NVDA, Apple and Tesla, order book on), on an Apple M4 Pro laptop. pcapmbo matches the C++ parser's speed with a fraction of its memory; the second pcapmbo row also builds the full MBO output.*

**Inside this project.** The study itself uses the same steps in project form. The course's C++ parser (byte-for-byte identical to the Python reference, 16 times faster) feeds a data reader that streams messages, book states and trades in one shared format, in time order and in batches small enough for any machine. An order-book module then replays the messages into the top five levels after every change. Its quality checks (crossed books, orders of unknown origin) stayed at zero on all 61 days for all three stocks, and the fill simulator agreed with it on every one of 63,918 queue checks.

### 8.2 A Claude skill: our tools and lessons for any order book

**What it is.** A *skill* is a folder of instructions and scripts that an AI assistant such as Claude loads when a task calls for it. We packaged this project's tested code and lessons as one (`skills/microstructure-lab/`), so that the assistant becomes a careful research partner for anyone working with order-book data, not only NVDA's. It ships with five tools, each a thin command-line wrapper around the code that produced this report.

| Tool | What it does |
|---|---|
| Rebuild the book | Order-by-order messages to the top five levels after every change, with data-quality counts. Conversions from Nasdaq ITCH and the academic LOBSTER format are documented. |
| Make features | Order flow imbalance, queue imbalance and the other features of this study, with forward labels, sampled on a clock or at book events. |
| Evaluate a forecast | R² against the training mean, Diebold–Mariano tests, per-day wins, a whole-day bootstrap, and the check that kills most strategies: is the move bigger than half the spread? |
| Generate orders | A schedule of posted orders with realistic feed and order delays, with or without a forecast steering them. |
| Simulate fills | The queue simulator of Section 4: fills, waiting times, trade-through fills, and markouts that measure adverse selection. |

**The checklist.** The most distinctive part is not code but a 21-point checklist for reviewing a high-frequency backtest, written from the mistakes this project avoided or caught. It covers:

- deciding on data before it could have arrived, and ignoring order latency;
- tuning on the test period;
- trading at the mid-price instead of paying the spread, and leaving out fees;
- assuming a posted order fills when the price merely touches it, and ignoring adverse selection;
- crediting a strategy for trading less, and comparing without random and perfect-foresight benchmarks;
- testing significance on rows instead of days.

Asked to review someone's backtest, the assistant works through every item, reruns what it can with the simulator, and gives a plain verdict on whether the strategy still makes money. Our NVDA results come with it as reference magnitudes: if someone's numbers on a similar stock are far better, the checklist says where to look first.

**Safe and tested.** The skill contains no market data, only ten seconds of synthetic messages for trying the tools, and its instructions tell the assistant to keep licensed data private. Its tests run every tool on the synthetic data and check that the packaged version works outside our repository. They also confirm that its fill simulator gives exactly the same fills as the backtest's. It installs into Claude Code or the Claude apps, and any other assistant can follow its instructions directly.

---

## 9. Conclusion

Order flow does predict the next price move in NVIDIA, Apple and Tesla: modestly, consistently and with trustworthy probabilities, mostly through the imbalance of the best queues. But the predictions are worth a fraction of a cent, trading costs cents, and the most reliable signals describe moves that are over before a realistic trader can act. Crossing the spread on them loses money at any horizon. Posting quotes loses to better-informed traders, and loses more the wider the spread. The forecast barely changes either result, while speed changes it a great deal. The question that matters for trading on order flow is not "can we predict the next tick?" but "can we act on it before everyone else?"

---

## References

- Cartea, Á., Jaimungal, S. and Penalva, J. (2015). *Algorithmic and High-Frequency Trading.* Cambridge University Press.
- Cont, R., Kukanov, A. and Stoikov, S. (2014). The price impact of order book events. *Journal of Financial Econometrics*, 12(1), 47–88.
- Diebold, F. X. and Mariano, R. S. (1995). Comparing predictive accuracy. *Journal of Business & Economic Statistics*, 13(3), 253–263.
- Glosten, L. R. and Milgrom, P. R. (1985). Bid, ask and transaction prices in a specialist market with heterogeneously informed traders. *Journal of Financial Economics*, 14(1), 71–100.
- Gould, M. D. and Bonart, J. (2016). Queue imbalance as a one-tick-ahead price predictor in a limit order book. *Market Microstructure and Liquidity*, 2(2).
- Ke, G., Meng, Q., Finley, T., Wang, T., Chen, W., Ma, W., Ye, Q. and Liu, T.-Y. (2017). LightGBM: a highly efficient gradient boosting decision tree. *Advances in Neural Information Processing Systems 30.*
- Nasdaq. *Nasdaq TotalView-ITCH 5.0 Specification.* Nasdaq, Inc.
- Newey, W. K. and West, K. D. (1987). A simple, positive semi-definite, heteroskedasticity and autocorrelation consistent covariance matrix. *Econometrica*, 55(3), 703–708.
- Stoikov, S. (2018). The micro-price: a high-frequency estimator of future prices. *Quantitative Finance*, 18(12), 1959–1966.

---

## Appendix

### A. Methods in brief

**Models.** Ridge regression on the 38 standardised features, with the penalty chosen on the validation days. LightGBM gradient-boosted trees (Ke et al., 2017), eight settings tuned on validation with early stopping. For the direction of the next move: logistic regression on queue imbalance alone and on all features, and a LightGBM classifier. After the settings were chosen, all models were refit on training plus validation days and scored once on April. The same procedure was run separately for each stock: each has its own models, trained only on its own data.

**Statistics.** Out-of-sample R² against the training mean. Hit rate only on observations where the mid moved. Diebold–Mariano tests on squared error or log loss with Newey–West variance. Day-level t-tests and counts of winning days. Bootstrap intervals that resample whole days.

**Backtest rules.**

- **Timing:** decisions at capture time plus 20 µs; orders and cancels reach the exchange 85 µs later.
- **Fills:** taking orders fill against the rebuilt book at arrival. Posted orders follow the queue simulator: we join at the back, orders ahead of us that trade or cancel move us up, a replaced order loses priority, and the price trading through our level fills us.
- **Costs:** a fee of $0.003 per share for taking liquidity, a rebate of $0.002 per share for posted orders that fill.
- **Size and risk:** 100 shares, inventory within ±500 shares, flat at the end of every day.
- **Fair comparison:** settings chosen on March with models trained only on earlier days. Strategies are compared at equal volume and against random-timing and perfect-foresight benchmarks.

### B. Reproducibility

All code, tests and documentation are in this repository. Every experiment has a single script and a documented command ([docs/experiments.md](docs/experiments.md)); full results tables are in [docs/results.md](docs/results.md). `scripts/run_stock.py` reruns the whole study for any Nasdaq ticker, and `scripts/compare_stocks.py` builds the cross-stock table (runbook: [tickets/T11-second-stock.md](tickets/T11-second-stock.md)). The market data is licensed for the course and is not included; only aggregate results are published. The figures are generated from the results tables by `scripts/make_report_figures.py`. A typeset PDF version of this report is in [report/main.pdf](report/main.pdf).

- **Project repository and website:** https://github.com/FIN-556-Market-Microstructures/project_repo, https://fin-556-market-microstructures.github.io/project_repo/
- **pcapmbo:** https://github.com/FIN-556-Market-Microstructures/pcapmbo
- **Claude skill:** `skills/microstructure-lab/` in this repository; packaged with `python scripts/package_skill.py`.

### C. Tools and AI assistance

*[Team to complete: describe how AI coding assistants were used, as required by the course.]*
