/** A host without the prefixes that don't make it another Publication. */
export const plainHost = (url: string) => new URL(url).hostname.replace(/^(www\d?|m|amp)\./, '');
