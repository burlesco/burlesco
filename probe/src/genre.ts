// Is an article news or opinion? Judged by the names of its sections, whether
// they come from its address or from its metadata.
import type { Genre } from './types.ts';

const OPINION = String.raw`(?:opini[aã]o|opini[oó]n|opinion|opini[ea]|colun(?:as?(?! vertebral)|istas?)|column(?:as?|istas?|ists?)|editoria(?:l|is)\b|blogs?\b|(?<!doen[çc]as.)cr[oô]nicas\b|ponto[- ]de[- ]vista)`;
const SECTION = new RegExp(`^${OPINION}(?:-[\\w-]+)?$`, 'i');
const NAMED = new RegExp(`(?<!\\p{L})${OPINION}`, 'iu');

const sections = (url: string) => new URL(url).pathname.split('/').filter(Boolean);

/** The last part of the address is the article's own title, so it doesn't count. */
export const genreOf = (url: string): Genre => /^blogs?\./i.test(new URL(url).hostname) || sections(url).slice(0, -1).some(s => SECTION.test(s)) ? 'opinion' : 'news';

/** Does the metadata, such as "Opinião" or "OpinionNewsArticle", name an opinion section? */
export const namesOpinion = (metadata: string) => NAMED.test(metadata);

/** Is this the address of an opinion section, rather than of an article in it? */
export const isOpinionSection = (url: string) => sections(url).length === 1 && SECTION.test(sections(url)[0]);
