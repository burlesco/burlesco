// GaúchaZH sends the whole article and hides it with CSS: when the Paywall
// applies, a class collapses the paragraphs and shows an offer below them.
// The page code undoes that CSS.
export default {
  id: 'gauchazh',
  name: 'GaúchaZH',
  matches: ['*://gauchazh.clicrbs.com.br/*'],

  blockRequests: [{
    urls: ['*://gauchazh.clicrbs.com.br/static/signwall.*.min.js'],
    types: ['script'],
  }],

  siteIdle: () => {
    const style = document.createElement('style');
    style.textContent = `
      .m-paid-content.paid-content-apply .article-content > div {
        height: auto !important;
        margin-bottom: 20px !important;
        opacity: 1 !important;
      }
      .m-paid-content.paid-content-apply .paid-content-template {
        display: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  },

  userscript: {
    // Not used by any current code; kept so the header stays the same.
    connect: ['gauchazh.clicrbs.com.br', 'gauchazh.clicrbs.com.br.'],
  },
};
