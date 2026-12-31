"""Write report1.html and report1.pdf: X threads summarizing the report, with its charts embedded.
Numbers in {{...}} are filled in from results/ by facts.py, like findings.html. Run document.py first: it draws the charts."""
import base64, html
from facts import *
from printpdf import print_pdf

LIMIT = 280  # X's limit for one post. The posts use no links or emoji, which X counts differently.

THREADS = [
    ("1. The dashboard's pair trade", [
        ("I built a dashboard that picks the best Hyperliquid perp pair trade: long one coin, short another, collect the funding gap. Then I backtested putting $10,000 into its top pick, rolled every 5 days. Here is what happened. (1/8)", None),
        ("Over the 180 days to {{last_day}}, the top pick at 1x leverage turned $10,000 into {{final('app_1x', 180)}}. Over 90 days, {{final('app_1x', 90)}}. That is not the whole story. (2/8)", "app_equity"),
        ("At 2x, the same picks were liquidated on August 4. At 3x, on July 29. One coin did it: CASHCAT, the short leg of every trade from July 16 to September 20, spiked. (3/8)", None),
        ("The 1x run survived by luck. On August 6, a further rise of about 2.5% in CASHCAT would have liquidated it too. Started on each of 30 consecutive days, the same rule was wiped out {{sweep('app_1x')['gone']}} times. (4/8)", None),
        ("Where did the profit come from? Thinly traded coins with extreme funding, the same coins that spike. Limited to coins trading over $1M a day, the 1x run lost {{pct(-S('app_1x_liquid', 180)['ret'] * 100)}} over 180 days. (5/8)", None),
        ("Advertised yield fades. Pairs showed an average {{pct(signal_apy('app_1x', 180), 0)}} APY when picked. On the median day they were held, they paid {{pct(median(held_apy('app_1x', 180)), 0)}}. (6/8)", "app_apy"),
        ("Two bugs in my own dashboard: it annualized funding as 3 payments a day, but Hyperliquid pays hourly, so its APYs were 8x too low. And it rewarded inverse correlation, which for a long/short pair makes both legs lose together. (7/8)", None),
        ("Takeaway: a funding pair trade in small caps is mostly a bet on not getting squeezed. Next: whether risk limits fix that. Not financial advice. (8/8)", None),
    ]),
    ("2. Risk limits and the trading bot", [
        ("Part 2: can risk limits fix the pair trade? I added a 5% intraday, 8% daily and 20% total drawdown limit, sized positions by volatility, and built a bot that trades up to five pairs, deciding every hour. (1/7)", None),
        ("The limits worked as insurance. With them, the original rule at 1x was never wiped out across 30 start dates, and its worst drawdown was {{pct(sweep('app_1x_limits')['mdd'], 0)}}. But it ended at {{final('app_1x_limits', 180)}}, against {{final('app_1x', 180)}} without. (2/7)", "compare"),
        ("Most of the protection came from smaller positions: volatility sizing averaged about {{round(avg_gross('app_1x_limits', 180), 1)}}x equity. A plain fixed 0.2x with no limits returned {{ret('app_0.2x', 180)}} over 180 days. (3/7)", None),
        ("The bot sticks to liquid coins, at least $2M a day, with legs that move together. Result: {{kfinal(180)}} over 180 days and {{kfinal(90)}} over 90, from $10,000. It lost money from all {{sweep('keeper')['lost']}} start dates. (4/7)", None),
        ("Why: in liquid coins funding is small. Over 180 days the bot collected {{usd(KS(180)['funding'])}} in funding, lost {{usd(-KS(180)['price'])}} on price moves between its legs, and paid {{usd(KS(180)['costs'])}} in costs. (5/7)", None),
        ("I also tested sending its orders through Pear Protocol, which adds 0.06% on each open and close. Trading costs rose about five to six times over 180 days, and the result still lost money. (6/7)", None),
        ("Lesson: stops cap losses. They do not create an edge. The bot has not traded real money. Not financial advice. (7/7)", None),
    ]),
    ("3. The boring trade that worked", [
        ("Part 3: the one version that made steady money in my tests was the boring one. Buy a coin's spot, short the same coin's perp, collect the funding. (1/6)", None),
        ("BTC, ETH, SOL, HYPE and ZEC on Hyperliquid, 70% of equity in spot and the rest as margin for the shorts. $10,000 became {{usd(SP('all five', 180)['final'])}} over 180 days ({{pct(SP('all five', 180)['apr'] * 100)}} a year) and {{usd(SP('all five', 90)['final'])}} over 90. (2/6)", "spot"),
        ("Worst drawdown: {{pct(spot_sweep()['mdd'])}}. Started on 30 different days, it ended between {{usd(spot_sweep()['low'])}} and {{usd(spot_sweep()['high'])}}. None of the start dates lost money. (3/6)", None),
        ("Why it is calmer: both sides are the same coin, so its price cancels out. A pair trade bets that two different coins keep moving together, and in a squeeze they do not. (4/6)", None),
        ("Caveats: the return is small. Except for HYPE, the spot tokens are bridged versions, and bridge risk is not modeled. This is one period of history, and funding can turn negative. (5/6)", None),
        ("Summary of all three: extreme funding is extreme for a reason. In these tests, collecting it safely meant liquid coins, small size and the same coin on both sides. Not financial advice. (6/6)", None),
    ]),
]

CSS = """@page{size:Letter;margin:0.8in}body{font:11pt/1.45 "Liberation Sans",Arial,Helvetica,sans-serif;color:#111;margin:0 auto;max-width:6.9in}
h1{font-size:18pt;margin:0 0 4pt}h2{font-size:14pt;margin:22pt 0 8pt;break-after:avoid}.sub{color:#444;margin:0 0 14pt}
.post{border:0.75pt solid #bbb;border-radius:6pt;padding:9pt 11pt;margin:0 0 9pt;break-inside:avoid}.post p{margin:0}
.count{font-size:8.5pt;color:#666;margin-top:5pt}img{display:block;width:100%;margin-top:8pt;border:0.5pt solid #ddd}
.new{break-before:page}"""


def build():
    out = [f"<h1>X threads: Hyperliquid funding trades, backtested</h1>",
           f'<p class="sub">Drafts summarizing the backtest report. $10,000 starting balance, data through {last_day}. Each post is under X\'s {LIMIT}-character limit; images are attached where shown.</p>']
    for n, (title, posts) in enumerate(THREADS):
        out.append(f'<h2{" class=new" if n else ""}>{html.escape(title)}</h2>')
        for text, img in posts:
            body = fill(text)
            assert "{{" not in body and len(body) <= LIMIT, (len(body), body)
            pic = ""
            if img:
                data = base64.b64encode((HERE / "report_images" / f"{img}.png").read_bytes()).decode()
                pic = f'<img src="data:image/png;base64,{data}" alt="{html.escape(IMAGE_ALT[img])}">'
            out.append(f'<div class="post"><p>{html.escape(body)}</p>{pic}<div class="count">{len(body)} characters{" · image attached" if img else ""}</div></div>')
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>X threads: Hyperliquid funding trades, backtested</title><style>{CSS}</style></head><body>{"".join(out)}</body></html>'


IMAGE_ALT = {"app_equity": "Account value by day under the dashboard's rule at four leverages",
             "app_apy": "Daily annualized funding yield under the dashboard's rule at 1x",
             "compare": "Account value: original rule, the same rule with limits, and the trading bot",
             "spot": "Account value: spot plus short perp, next to the trading bot"}

if __name__ == "__main__":
    page = HERE / "report1.html"
    page.write_text(build())
    print_pdf(page, HERE / "report1.pdf")
    for title, posts in THREADS:
        print(title, [len(fill(t)) for t, _ in posts])
