/** A host without the prefixes that don't make it another Publication. */
export const plainHost = (url: string) => new URL(url).hostname.replace(/^(www\d?|m|amp)\./, '');

/** The host a request ended on, when that is another Publication's; otherwise null. */
export const movedHost = (asked: string, got: string) => plainHost(got) !== plainHost(asked) ? new URL(got).hostname : null;
