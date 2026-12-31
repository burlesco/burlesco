# Paywall probe

Give it a Publication's homepage and it tells you whether there is a Paywall, which kind, and what triggers it. It knows nothing about any particular Publication, and it doesn't test Burlesco. The terms are defined in [GLOSSARY.md](../GLOSSARY.md).

```sh
npm ci
npm run probe -- https://www.example.com/      # any homepage
npm run probe -- folha estadao                 # names from publications.json
npm run analyse -- results/<run>               # judge saved visits again, offline
npm test                                       # local pages whose Paywalls are known
```

It needs Firefox, and Node 22.18 or newer. Set `FIREFOX_PATH` if Firefox isn't in its usual place. A run takes several minutes per Publication, headless and muted. `--headed` shows the browser, `--articles` and `--sequence` set how many articles to open, and `--parallel` sets how many Publications to visit at once.

## What it reports

For news and for opinion separately:

| | |
| --- | --- |
| Paywall | yes, no or unknown; soft, hard or mixed |
| Trigger | every article, selected articles, or a used-up Allowance |
| Allowance | how many articles are free, and whether the browser or the server counts them |
| Appears | in the server's response, on load, after a delay, or on scroll |
| Concealment | overlay (covered, clipped, blurred, faded, hidden, scroll locked), removal, or unrendered |
| Releases | which changes made the text arrive: reading the HTML, clearing storage, a Google Referer, blocking the Paywall vendor or other third parties, Googlebot's user agent |
| Asks for | a subscription or a free account, with the prompt's own words |
| Confidence | high, medium or low, with notes on whatever stayed inconclusive |

Each run is saved in `results/`, which Git ignores: `report.md`, plus a `findings.json`, the visits and the screenshots of each Publication.

## How it decides

1. **Find articles** in the news sitemap, the feeds and the homepage, recent ones first, taking turns between sections.
2. **Visit** each one as a first-time reader, in a new session. Then one reader opens articles in a row, to find an Allowance.
3. **Repeat** every block in a new session. That separates a paid article from a used-up Allowance, and catches Paywalls that come and go.
4. **Try the Releases** where the text never arrived. The verdict is *hard* only when at least three of them gave a usable page and none had the text.

A visit only records evidence: the HTML, page data, what was visible, prompts, screenshots. The judgement comes afterwards, by comparing the text a reader could see with the fullest copy of the same article that any visit received. A subscription prompt alone proves nothing, since open articles have them too.

When something else gets in the way (a Consent wall, a Bot wall, a page that isn't an article), the verdict is *inconclusive*, not a guess.

## Limits

- An Allowance counted per IP address may already be used up when the run starts. If the prompt says so, the report does too; its size then needs another network or another day.
- An Allowance larger than `--sequence` isn't reached, and looks like no Paywall. If the pages load a Paywall vendor or declare articles as paid, the report says so and lowers its confidence.
- *Hard* means that no Release tried here worked. An endpoint that serves the full text to a request the page never makes would go unnoticed.
- A teaser of 200 words or more, hidden by an overlay on a Publication that doesn't declare its articles' length, can be taken for the whole article, making a hard Paywall look soft.
- Only full page loads are tested, not articles opened by clicking inside a single-page site.

## When it gets a site wrong

Add the situation to `test/site.ts` as a page with a known answer, see the test fail, then fix it.

- `src/discover.ts` finds articles; `src/experiment.ts` decides which visits to make
- `src/browser.ts` and `src/page.ts` make one visit
- `src/text.ts` gets article text out of HTML and data; `src/analyse.ts` judges
