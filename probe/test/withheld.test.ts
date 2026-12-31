// Text removed, never shown, or held back by the server.
import { softOnEveryArticle } from './support.ts';

softOnEveryArticle([
  ['removal', { concealment: 'removal', moment: 'load', release: 'read-html' }],
  ['removal-stray', { concealment: 'removal', moment: 'load', release: 'read-html' }],
  ['delay', { concealment: 'removal', moment: 'delay' }],
  ['scroll', { concealment: 'removal', moment: 'scroll' }],
  ['unrendered', { concealment: 'unrendered', moment: 'load' }],
  ['vendor', { concealment: 'removal', moment: 'load', release: 'block-vendor' }],
  ['brief-overlaid', { concealment: 'removal', moment: 'load', release: 'block-vendor' }],
  ['referer', { concealment: null, moment: 'server', release: 'referer-google' }],
  ['googlebot', { concealment: null, moment: 'server', release: 'ua-googlebot' }],
]);
