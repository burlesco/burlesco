# Burlesco

Burlesco lets people read Publications without a subscription by getting past their Paywalls. One set of Rules produces every Target.

## Language

**Publication**:
A news site, reachable on one or more domains, whether or not Burlesco has a Rule for it. A Publication with a Rule is the unit people turn on or off.
_Avoid_: site, domain, host

**Rule**:
The complete description of how Burlesco gets past one Publication's Paywall: where it applies and which Techniques run on each Target.
_Avoid_: config, profile, spec

**Technique**:
One way of getting past a Paywall, such as blocking a script, stripping cookies, changing a request header or running code on the page.
_Avoid_: strategy, method, bypass

**Target**:
A product built from the Rules for people to install: today the userscript and the Firefox extension.
_Avoid_: platform

**Site environment**:
Where code runs alongside the Publication's own scripts, so it can see and replace what they use (for example `window.fetch`), but with no powers beyond theirs.
_Avoid_: page world, main world

Here "site" means the page's own scripts, not the Publication. The term and the `siteStart`/`siteIdle` Technique names keep that word for that reason.

**Privileged environment**:
Where userscript and extension code runs: it sees the Publication's page but not its scripts, and has powers those scripts lack, such as cross-origin requests.
_Avoid_: isolated world, sandbox, browser environment, extension environment

## Paywall detection

**Paywall**:
Whatever keeps an article's text from a reader who hasn't paid.
_Avoid_: wall, gate, barrier

**Soft paywall**:
A Paywall where an anonymous browser receives the text, or gets it by changing something under its own control, such as storage, headers, the scripts it runs or the endpoint it calls.
_Avoid_: porous paywall, leaky paywall

**Hard paywall**:
A Paywall that nothing an anonymous browser changes will release: the text arrives only for an account the server recognises, whether paid or free. Burlesco doesn't get past these.
_Avoid_: strict paywall, registration wall (as a separate category)

**Trigger**:
What makes a Paywall apply to an article: *every article*, *selected articles* (some are paid, whoever the reader is) or a used-up *Allowance*. When the Paywall then appears on the page is its *moment*.
_Avoid_: cause, activation

**Genre**:
Whether an article is news or opinion. Columns, blogs and editorials count as opinion. A Paywall is judged separately for each Genre, because Publications often treat the two differently.
_Avoid_: editorial, kind, type, section

**Allowance**:
How many articles a reader gets before a Paywall applies to them, if any. It depends on the reader's history and is separate from whether the Paywall is soft or hard.
_Avoid_: meter (for the axis as a whole), quota, free limit

**Concealment**:
How a Soft paywall keeps text the browser already has from the reader: an *overlay* (the text is on the page but covered, clipped, blurred, faded, hidden or out of reach because the page won't scroll), a *removal* (a script deletes the text after it arrives) or *unrendered* (the text arrives in page data or an API response but is never put on the page).
_Avoid_: cosmetic paywall, hiding method

**Release**:
A change under the browser's control that gets the text a Paywall holds back, such as clearing storage, sending a Google Referer or reading the HTML the server sent. Each Release corresponds to a Technique.
_Avoid_: bypass, unlock, method

**Prompt**:
Text on the page that asks the reader to pay, subscribe, register or log in. One alone doesn't show a Paywall, because open articles have them too.
_Avoid_: call to action, banner

**Teaser**:
The start of an article, sent in place of the whole text.
_Avoid_: preview, excerpt

**Consent wall**:
A privacy-consent dialog that covers the page. It isn't a Paywall, but it can hide one.
_Avoid_: cookie wall, GDPR wall

**Bot wall**:
A page served instead of the article because the Publication took the browser for automation. It isn't a Paywall, and it leaves the verdict inconclusive.
_Avoid_: captcha wall, block page

**Verdict**:
What Paywall detection concludes about one article: *open* (no Paywall applied), *soft*, *hard* or *inconclusive* (something else, such as a Consent wall or a Bot wall, prevented a judgement).
_Avoid_: result, status
