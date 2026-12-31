# Paywall probe

Give it a Publication's homepage and it tells you whether there is a Paywall, which kind, and what triggers it. It knows nothing about any particular Publication, and it doesn't test Burlesco. The terms are defined in [GLOSSARY.md](../GLOSSARY.md).

```sh
npm ci
npm run probe -- https://www.example.com/      # any homepage
npm run probe -- folha estadao                 # names from publications.json
npm run analyse -- results/<run>               # judge saved visits again, offline
npm run compare -- results/<run> results/<run> # what two runs agree on, offline
npm test                                       # local pages whose Paywalls are known
```

It needs Firefox, and Node 22.18 or newer. Set `FIREFOX_PATH` if Firefox isn't in its usual place. A run takes several minutes per Publication, headless and muted. `--headed` shows the browser, `--articles` and `--sequence` set how many articles to open, `--parallel` sets how many Publications to visit at once, and `--out` sets where to save the run.

## What it reports

For news and for opinion separately:

| | |
| --- | --- |
| Paywall | yes, no or unknown; soft, hard or mixed |
| Trigger | every article, selected articles, or a used-up Allowance; inconclusive when a count kept by the server would explain the blocks as well |
| Allowance | how many articles are free, and whether the browser or the server counts them |
| Appears | in the server's response, on load, after a delay, or on scroll |
| Concealment | overlay (covered, clipped, blurred, faded, hidden, scroll locked), removal, or unrendered |
| Releases | which changes made the text arrive: reading the HTML, clearing storage, a Google Referer, blocking the Paywall vendor or other third parties, Googlebot's user agent |
| Asks for | a subscription or a free account, with the prompt's own words |
| Confidence | high, medium or low, with notes on whatever stayed inconclusive |

If the Publication has moved to another host, the report names it.

Each run is saved in `results/`, which Git ignores: `report.md`, `run.json`, plus a `findings.json`, the visits and the screenshots of each Publication. `run.json` holds the settings and the public IP address the run came from, since some Publications count articles per IP. The address comes from api.ipify.org, is stored only there, and stays empty if that service can't be reached.

To be surer of an answer, run the probe twice and compare. Whatever the two runs disagree on comes out as inconclusive.

## How it decides

1. **Find articles** in the news sitemap, the feeds and the homepage, recent ones first, taking turns between sections.
2. **Visit** each one as a first-time reader, in a new session. If none can be read, try as many again. Then one reader opens articles in a row, to find an Allowance.
3. **Open other articles** when nothing new opened after the first block. One that opens shows that the blocked ones are paid, and not that a count kept by the server ran out.
4. **Repeat**: every article is seen at least twice, and every block is repeated in a new session. That separates a paid article from a used-up Allowance, and catches Paywalls that come and go.
5. **Try the Releases** where the text never arrived, or may be only a teaser. The verdict is *hard* only when at least three of them gave a usable page and none had the text.

A visit only records evidence: the HTML, page data, what was visible, prompts, screenshots. The judgement comes afterwards, by comparing the text a reader could see with the fullest copy of the same article that any visit received.

A subscription prompt alone proves nothing, since open articles have them too. When a prompt follows text the reader can see in full, the probe needs to know whether that text is the whole article. It is when its length is close to the one the page declares or, when none is declared, when it has 500 words or more. It is a teaser when it has fewer than 500 words and the page declares a much longer text, unless it also declares the article as free, or when it has fewer than 100 words and is declared as paid. Unless the article is declared as paid and also declares a longer text, the report notes this and lowers its confidence. Otherwise the verdict is *inconclusive*, even if the same prompt also appears beside whole articles. The same goes for fewer than 500 words that are covered, clipped, blurred or faded: what is under the Paywall may be only a teaser.

When something else gets in the way (a Consent wall, a Bot wall, a page that isn't an article), the verdict is *inconclusive*, not a guess.

## Limits

- An Allowance counted per IP address may already be used up when the run starts. If the prompt says so, the report does too; its size then needs another network or another day.
- Where a new session is enough to read the text, the other Releases aren't tried, and the report says so.
- An Allowance larger than `--sequence` isn't reached, and looks like no Paywall. Nor is one the server counts, when the whole run opens fewer articles than it allows. If the pages load a Paywall script or declare articles as paid, the report says so and lowers its confidence.
- *Every article* means every article visited, normally twice `--articles`. A Publication that leaves only a few open may look the same. With fewer than 8 blocked articles the confidence is never high.
- Text that a script removed, leaving only a prompt that whole articles show too, is *inconclusive*: that prompt may be an ad.
- *Hard* means that no Release tried here worked. An endpoint that serves the full text to a request the page never makes would go unnoticed.
- A teaser of 500 words or more, on a Publication that doesn't declare its articles' length, is taken for the whole article, with the confidence lowered if a prompt follows all but one of them.
- *No* is only certain when at least two open articles are known to be whole: declared as free, as long as they declare, or 500 words or more with no prompt after them.
- A teaser with no prompt after it, not declared as paid and with no declared length, looks like a short open article. So does one whose prompt is worded in a way `src/prompts.ts` doesn't foresee.
- An article blocked on some first visits and readable on others is reported as such, with the confidence lowered: there is a Paywall, but it comes and goes.
- Only full page loads are tested, not articles opened by clicking inside a Publication that works as a single-page app.

## When it gets a Publication wrong

Add the situation to `test/publication.ts` as a page with a known answer, see the test fail, then fix it. Situations that are hard to stage in a browser go in `test/judge.test.ts` as made-up visits.

- `src/discover.ts` finds articles and `src/genre.ts` tells news from opinion; `src/experiment.ts` decides which visits to make
- `src/browser.ts` and `src/page.ts` make one visit
- `src/text.ts` and `src/page-data.ts` get article text out of HTML and data; `src/reference.ts` picks the fullest copy
- `src/judge-visit.ts`, `src/judge-article.ts` and `src/judge-genre.ts` judge, each from the findings of the one before; `src/analyse.ts` runs them
- `src/compare.ts` compares two runs
