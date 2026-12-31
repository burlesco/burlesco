// Text on the page that the reader is kept from.
import { softOnEveryArticle } from './support.ts';

softOnEveryArticle([
  ['modal', { concealment: 'overlay (covered)', moment: 'load' }],
  ['modal-lock', { concealment: 'overlay (covered, locked)', moment: 'load' }],
  ['blur', { concealment: 'overlay (blurred)', moment: 'load' }],
  ['clip', { concealment: 'overlay (clipped)', moment: 'load' }],
  ['fade', { concealment: 'overlay (faded)', moment: 'load' }],
  ['hide', { concealment: 'overlay (hidden)', moment: 'load' }],
  ['promo-on-top', { concealment: 'overlay (hidden)', moment: 'load' }],
]);
