// Paywall software, recognised by the requests it makes or the markup it adds.
export const VENDORS: { name: string; request: RegExp; html?: RegExp }[] = [
  { name: 'Piano (tinypass)', request: /tinypass\.com|piano\.io/i },
  { name: 'Netdeal', request: /netdeal/i, html: /_netdealPaywall/i },
  { name: 'Fivewall', request: /fivewall/i },
  { name: 'Arc Subscriptions', request: /\/arc\/subs\//i },
  { name: 'Poool', request: /poool\.fr|poool\.(?:tech|net)/i },
  { name: 'Zephr', request: /zephr/i },
  { name: 'Leaky Paywall', request: /leaky-paywall/i, html: /leaky_paywall/i },
  { name: 'Pelcro', request: /pelcro/i },
  { name: 'Evolok', request: /evolok|\/ev-em(?:\.min)?\.js/i },
  { name: 'MediaPass', request: /mediapass/i },
  { name: 'Google Subscribe / Reader Revenue', request: /news\.google\.com\/swg/i },
  { name: 'Memberful', request: /memberful/i },
];

/** Names that give a Paywall script away. */
const TELLING = String.raw`pay-?wall|sign-?wall|reg-?wall|/meter(?:ing)?[-_/.]`;

/** Requests worth blocking or reporting: a known vendor, or a name that gives itself away. */
export const PAYWALL_REQUEST = new RegExp(
  [...VENDORS.map(v => v.request.source), TELLING, String.raw`subscri(?:ber|ption)s?[-_/.]`].join('|'), 'i');

/** A Paywall script nobody above makes, judged by its address without the query, which may only quote another. */
const OWN = new RegExp(TELLING, 'i');

export const vendorsOf = (requests: string[], html: string): string[] => {
  const known = VENDORS.filter(v => requests.some(r => v.request.test(r)) || v.html?.test(html)).map(v => v.name);
  return known.length || !requests.some(r => OWN.test(r.split('?')[0])) ? known : ['unknown (its own script)'];
};
