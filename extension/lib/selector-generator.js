(function (global) {
  function escapeCssIdentifier(value) {
    return value.replace(/([!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
  }

  function getStableAttributes(element) {
    const attrs = [];
    if (!element.attributes) return attrs;
    for (const attr of element.attributes) {
      const name = attr.name;
      if (name === 'id' || name === 'class') continue;
      if (name.startsWith('data-')) {
        attrs.push({ name, value: attr.value });
      }
    }
    return attrs;
  }

  function isUniqueSelector(selector, context) {
    const root = context || (typeof document !== 'undefined' ? document : null);
    if (!root) return false;
    try {
      return root.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }

  function generateClassSelector(element) {
    const classes = Array.from(element.classList ?? []).filter((c) => !/[0-9]{5,}/.test(c));
    if (classes.length === 0) return '';

    let selector = element.tagName.toLowerCase();
    for (const cls of classes) {
      const nextSelector = `${selector}.${escapeCssIdentifier(cls)}`;
      if (isUniqueSelector(nextSelector)) {
        return nextSelector;
      }
    }

    // Use all classes if unique
    const fullClassSelector = `${element.tagName.toLowerCase()}.${classes.map(escapeCssIdentifier).join('.')}`;
    if (isUniqueSelector(fullClassSelector)) {
      return fullClassSelector;
    }

    return '';
  }

  function generateNthChildSelector(element) {
    const tag = element.tagName.toLowerCase();
    const siblings = Array.from(element.parentNode?.children ?? []);
    const sameTagSiblings = siblings.filter((s) => s.tagName === element.tagName);
    if (sameTagSiblings.length <= 1) {
      return tag;
    }
    const index = sameTagSiblings.indexOf(element) + 1;
    return `${tag}:nth-of-type(${index})`;
  }

  function generatePathSelector(element, maxDepth) {
    const limit = maxDepth || 5;
    const parts = [];
    let current = element;
    let depth = 0;

    while (current && current !== document.body && depth < limit) {
      let selector = generateClassSelector(current);
      if (!selector) {
        const id = current.id ? `#${escapeCssIdentifier(current.id)}` : '';
        if (id && isUniqueSelector(id)) {
          parts.unshift(id);
          break;
        }
        selector = generateNthChildSelector(current);
      }
      parts.unshift(selector);
      current = current.parentElement;
      depth++;
    }

    if (current === document.body) {
      parts.unshift('body');
    }

    return parts.join(' > ');
  }

  function generateSelector(element) {
    if (!element) return '';

    // Prefer ID
    if (element.id) {
      const idSelector = `#${escapeCssIdentifier(element.id)}`;
      if (isUniqueSelector(idSelector)) return idSelector;
    }

    // Prefer data-testid
    const testId = element.getAttribute?.('data-testid');
    if (testId) {
      const testIdSelector = `[data-testid="${escapeCssIdentifier(testId)}"]`;
      if (isUniqueSelector(testIdSelector)) return testIdSelector;
    }

    // Stable attributes
    for (const attr of getStableAttributes(element)) {
      const attrSelector = `[${attr.name}="${escapeCssIdentifier(attr.value)}"]`;
      if (isUniqueSelector(attrSelector)) return attrSelector;
    }

    // Class-based
    const classSelector = generateClassSelector(element);
    if (classSelector) return classSelector;

    // Path-based
    return generatePathSelector(element);
  }

  function generateXPath(element) {
    if (!element) return '';
    if (element === document.body) return '/html/body';

    const parts = [];
    let current = element;

    while (current && current.nodeType === Node.ELEMENT_NODE) {
      const tag = current.tagName.toLowerCase();
      const siblings = Array.from(current.parentNode?.children ?? []);
      const sameTagSiblings = siblings.filter((s) => s.tagName === current.tagName);
      const index = sameTagSiblings.indexOf(current) + 1;
      const part = sameTagSiblings.length <= 1 ? tag : `${tag}[${index}]`;
      parts.unshift(part);
      current = current.parentElement;
    }

    return '/' + parts.join('/');
  }

  function generateDomPath(element) {
    const path = [];
    let current = element;

    while (current && current !== document.body && current !== document.documentElement) {
      const tag = current.tagName.toLowerCase();
      const id = current.id ? `#${escapeCssIdentifier(current.id)}` : '';
      const classes = Array.from(current.classList)
        .filter((c) => !/[0-9]{5,}/.test(c))
        .slice(0, 2)
        .join('.');
      const suffix = id || (classes ? `.${classes}` : '');
      path.unshift(`${tag}${suffix}`);
      current = current.parentElement;
    }

    return path;
  }

  global.GogglesSelectorGenerator = {
    generateSelector,
    generateXPath,
    generateDomPath,
  };
})(typeof window !== 'undefined' ? window : globalThis);
