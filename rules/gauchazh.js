// GaúchaZH ships the whole article in __ISOMORPHIC_DATA__; once the signwall
// is blocked, the page code puts it back into the page.
export default {
  id: 'gauchazh',
  name: 'GaúchaZH',
  matches: ['*://gauchazh.clicrbs.com.br/*'],

  blockRequests: [{
    urls: ['*://gauchazh.clicrbs.com.br/static/signwall.*.min.js'],
    types: ['script'],
  }],

  siteIdle: () => {
    (async () => {
      const data = JSON.parse(decodeURI(window.__ISOMORPHIC_DATA__)).state.apollo.ROOT_QUERY;
      const key = Object.keys(data).filter(key => key.includes('article'))[0];

      // Embeds need their iframes and markup, so drop only what can run code
      // in the page. Scripts never ran here: parsed HTML doesn't run them.
      const isUnsafe = ({ name, value }) => {
        if (/^on/i.test(name) || name === 'srcdoc') return true;
        if (!/^(xlink:href|href|src|action|formaction)$/i.test(name)) return false;
        try {
          return new URL(value, document.baseURI).protocol === 'javascript:';
        } catch {
          return true;
        }
      };
      const toParagraph = html => {
        const { body } = new DOMParser().parseFromString(html, 'text/html');
        body.querySelectorAll('script, object, embed, base, meta, animate, set')
          .forEach(el => el.remove());
        body.querySelectorAll('*').forEach(el => {
          [...el.attributes].filter(isUnsafe).forEach(attr => el.removeAttributeNode(attr));
        });
        const paragraph = document.createElement('div');
        paragraph.className = 'article-paragraph';
        paragraph.append(...body.childNodes);
        return paragraph;
      };
      // Some components, such as images, have no HTML.
      const content = data[key].article_body_components
        .map(item => item.html || item.data?.embed)
        .filter(Boolean)
        .map(toParagraph);

      while (true) {
        const article = document.querySelector('.article-paragraph');
        if (article === null) {
          await new Promise(r => setTimeout(r, 1000));
          continue;
        }

        article.after(...content);
        document.querySelectorAll('.article-paragraph').forEach(item => {
          item.style.opacity = '1';
        });
        document.querySelectorAll('a').forEach(item => {
          item.addEventListener('click', (e) => {
            e.stopImmediatePropagation();
            return false;
          });
        });

        const style = document.createElement('style');
        style.textContent = '.paid-content-template::before { display: none; }';
        (document.head || document.documentElement).appendChild(style);

        break;
      }
    })();
  },

  userscript: {
    // Not used by any current code; kept so the header stays the same.
    connect: ['gauchazh.clicrbs.com.br', 'gauchazh.clicrbs.com.br.'],
  },
};
