// What each Target does for GaúchaZH today, before the migration.
//
// userscript: burlesco/userscript src/burlesco.user.js (v14.2)
//   - @webRequestItem gauchazh.clicrbs.com.br/static/signwall.*.min.js (:104)
//   - @connect gauchazh.clicrbs.com.br and gauchazh.clicrbs.com.br. (:14-15);
//     no current code uses them
//   - DOMContentLoaded, /gauchazh\.clicrbs\.com\.br/ (:190-226), injected
//     <script>: rebuilds the article from __ISOMORPHIC_DATA__, then appends
//     `script` where it means `style` (#428), which throws in the page
//   - @match also lists *.zh.clicrbs.com.br and api.clicrbs.com.br (:30-31),
//     where nothing runs. They are not in the Rule's matches, because the
//     page code would then run there too; the header loses those 2 lines.
// firefox: burlesco/burlesco src/ (v14.0)
//   - background.js BLOCKLIST.gauchazh: scriptBlocking of the same signwall
//   - content.js INJECTION.gauchazh (document_idle, injected <script>): the
//     same code, with the same bug
// Changed on purpose since the migration, on both Targets: the page already
// holds the whole article, so the page code no longer rebuilds it. It only
// undoes the CSS that hides it, which also fixes #428.
export default {
  id: 'gauchazh',
  userscript: {
    blockRequests: [
      { urls: ['*://gauchazh.clicrbs.com.br/static/signwall.*.min.js'] },
    ],
    connect: ['gauchazh.clicrbs.com.br', 'gauchazh.clicrbs.com.br.'],
    siteIdle: [[
      '.m-paid-content.paid-content-apply .article-content > div',
      'height: auto !important',
      '.paid-content-template',
      '.appendChild(style)',
    ]],
  },
  firefox: {
    blockRequests: [{
      urls: ['*://gauchazh.clicrbs.com.br/static/signwall.*.min.js'],
      types: ['script'],
    }],
    siteIdle: [[
      '.m-paid-content.paid-content-apply .article-content > div',
      'height: auto !important',
      '.paid-content-template',
      '.appendChild(style)',
    ]],
  },
};
