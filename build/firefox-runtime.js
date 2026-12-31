// The Firefox background's engine. These are real functions, copied into
// background.js with toString(), next to the generated data they read:
//   NETWORK    { <Publication id>: { blockRequests, blockCookies, setRequestHeader } }
//   REQUEST_TYPES  { <network Technique>: [request types] }, from the
//              Technique descriptors in targets.js
//   LISTENERS  [] of [event, listener], so the engine can be undone
// Each one may call only the others and matchPatternToRegExp.
/* global NETWORK, REQUEST_TYPES, LISTENERS */
import { matchPatternToRegExp } from './match-pattern.js';

// Registers every Publication's network Techniques. `sites` is the options page's
// stored { <Publication id>: boolean }; a Publication set to false is skipped.
export function applyNetwork(sites = {}) {
  const web = browser.webRequest;
  const without = (headers, name) =>
    headers.filter(h => h.name.toLowerCase() !== name);
  for (const [id, techniques] of Object.entries(NETWORK)) {
    if (sites[id] === false) continue;
    for (const { urls, except, types } of techniques.blockRequests) {
      const allowed = except.map(matchPatternToRegExp);
      listen(web.onBeforeRequest,
        details => ({ cancel: !allowed.some(re => re.test(details.url)) }),
        { urls, types }, ['blocking']);
    }
    for (const { urls } of techniques.blockCookies) {
      const types = REQUEST_TYPES.blockCookies;
      listen(web.onBeforeSendHeaders,
        details => ({ requestHeaders: without(details.requestHeaders, 'cookie') }),
        { urls, types }, ['blocking', 'requestHeaders']);
      listen(web.onHeadersReceived,
        details => ({ responseHeaders: without(details.responseHeaders, 'set-cookie') }),
        { urls, types }, ['blocking', 'responseHeaders']);
    }
    for (const { urls, name, value } of techniques.setRequestHeader) {
      listen(web.onBeforeSendHeaders,
        details => ({
          requestHeaders: [
            ...without(details.requestHeaders, name.toLowerCase()),
            { name, value },
          ],
        }),
        { urls, types: REQUEST_TYPES.setRequestHeader },
        ['blocking', 'requestHeaders']);
    }
  }
}

// The network Techniques this background carries, as data keyed by Publication id:
// { <Publication id>: { blockRequests, blockCookies, setRequestHeader } }. Part of
// the output's contract, for tests and for debugging from the console.
export function networkTechniques() {
  return NETWORK;
}

// Undoes applyNetwork, so it can run again with new choices.
export function removeNetwork() {
  for (const [event, listener] of LISTENERS.splice(0)) {
    event.removeListener(listener);
  }
}

// Applies the stored choices now, and again whenever the options page
// saves new ones.
export function startNetwork() {
  // Undo and redo together, so saves in quick succession can't stack up.
  const load = () => browser.storage.local.get('sites').then(({ sites }) => {
    removeNetwork();
    applyNetwork(sites);
  });
  browser.runtime.onMessage.addListener(message => {
    if (message === 'update') load();
  });
  load();
}

export function listen(event, listener, filter, extra) {
  event.addListener(listener, filter, extra);
  LISTENERS.push([event, listener]);
}
