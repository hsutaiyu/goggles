(function (global) {
  function findSourceMapUrls() {
    const urls = [];

    // Check script tags for sourceMappingURL comments
    for (const script of document.querySelectorAll('script')) {
      if (script.src) {
        urls.push(`${script.src}.map`);
      }
      if (script.textContent) {
        const match = script.textContent.match(/\/# sourceMappingURL=(.+)/);
        if (match) {
          urls.push(match[1].trim());
        }
      }
    }

    // Check inline style tags
    for (const style of document.querySelectorAll('style')) {
      const match = style.textContent.match(/\/*# sourceMappingURL=(.+?)\*\//);
      if (match) {
        urls.push(match[1].trim());
      }
    }

    // Check linked stylesheets asynchronously would require fetching; skip in MVP
    return Array.from(new Set(urls));
  }

  function getSourceMapForElement(_element) {
    const urls = findSourceMapUrls();
    if (urls.length === 0) return undefined;

    return {
      sourceMapUrl: urls[0],
      file: undefined,
      line: undefined,
      column: undefined,
    };
  }

  global.GogglesSourceMaps = {
    getSourceMapForElement,
  };
})(typeof window !== 'undefined' ? window : globalThis);
