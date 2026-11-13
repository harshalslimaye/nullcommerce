// What the shopper sees of a page after each action: its address, title, readable text, and the
// elements it can act on, each with a number (`ref`) the actions use. Nothing is ever typed or clicked
// except through those refs.
import type { Page } from 'playwright-core';

export type ElementKind = 'link' | 'button' | 'input' | 'select' | 'textarea' | 'summary' | 'other';

export type PageElement = {
  ref: number;
  kind: ElementKind;
  // What a person would read on or beside it.
  name: string;
  // For a link, where it goes.
  href?: string;
  // For an input, its type (text, search, email…).
  inputType?: string;
  // A box for searching the store: the only place a shopper may type words.
  isSearchBox?: boolean;
  // A box for a postal code to check delivery: the only place a shopper may type its own postal code.
  isPostalCodeBox?: boolean;
  // For a select, the choices it offers.
  options?: string[];
};

export type PageView = {
  url: string;
  title: string;
  // Readable text, cut to a size a model can take.
  text: string;
  elements: PageElement[];
  // A product page, worked out in code so every shopper counts products the same way.
  isProduct: boolean;
};

// Enough text for a model to understand a page without filling its context, as in `fetch-page`.
export const maxTextChars = 20_000;
export const maxElements = 300;

// The element whose ref is `ref`, as a selector for Playwright.
export const refSelector = (ref: number) => `[data-nc-ref="${ref}"]`;

// Product paths on common store platforms, used when the page itself does not say.
const productPath = /\/products?\/[^/]+/i;

// Runs inside the page. Kept as plain JavaScript in a string, so nothing a bundler adds to compiled
// functions can break it. It numbers the visible elements a shopper can act on by setting a
// `data-nc-ref` attribute (renumbered on every read) and returns them with the page's text.
const collectScript = `(({ maxTextChars, maxElements }) => {
  const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim();
  const selector = [
    'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
    '[role="button"]', '[role="link"]', '[role="tab"]', '[role="checkbox"]', '[role="radio"]',
    '[role="option"]', '[role="menuitem"]',
  ].join(',');

  for (const old of document.querySelectorAll('[data-nc-ref]')) old.removeAttribute('data-nc-ref');

  const visible = (element) => {
    if (element.closest('[hidden], [aria-hidden="true"]')) return false;
    const style = getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    // An open <details> shows its content; a closed one hides everything but its summary.
    const details = element.closest('details');
    if (details && !details.open && element.tagName !== 'SUMMARY' && !element.closest('summary')) {
      return false;
    }
    return element.getClientRects().length > 0;
  };

  const labelOf = (element) => {
    if (element.id) {
      const label = document.querySelector('label[for="' + CSS.escape(element.id) + '"]');
      if (label) return clean(label.textContent);
    }
    return clean(element.closest('label')?.textContent);
  };

  const nameOf = (element) =>
    clean(element.getAttribute('aria-label')) ||
    clean(element.innerText) ||
    labelOf(element) ||
    clean(element.getAttribute('placeholder')) ||
    clean(element.getAttribute('title')) ||
    clean(element.querySelector('img')?.getAttribute('alt')) ||
    clean(element.getAttribute('value')) ||
    clean(element.getAttribute('name'));

  const kindOf = (element) => {
    const tag = element.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button') return 'button';
    if (['input', 'select', 'textarea', 'summary'].includes(tag)) return tag;
    const role = element.getAttribute('role');
    if (role === 'link') return 'link';
    if (role === 'button' || role === 'tab' || role === 'menuitem') return 'button';
    return 'other';
  };

  const describe = (element) =>
    [element.getAttribute('name'), element.id, element.getAttribute('placeholder'),
      element.getAttribute('aria-label'), element.getAttribute('autocomplete'), labelOf(element)]
      .filter(Boolean).join(' ').toLowerCase();

  const elements = [];
  for (const element of document.querySelectorAll(selector)) {
    if (elements.length >= maxElements) break;
    if (!visible(element)) continue;

    const ref = elements.length + 1;
    element.setAttribute('data-nc-ref', String(ref));
    const kind = kindOf(element);
    const item = { ref, kind, name: nameOf(element).slice(0, 120) };

    if (kind === 'link' && element.href) item.href = element.href;
    if (kind === 'input' || kind === 'textarea') {
      const type = (element.getAttribute('type') || 'text').toLowerCase();
      item.inputType = type;
      const words = describe(element);
      const typeable = ['text', 'search', 'tel', 'number', ''].includes(type) || kind === 'textarea';
      if (type === 'search' || element.getAttribute('role') === 'searchbox' ||
          element.closest('form[role="search"]') || (typeable && /search/.test(words))) {
        item.isSearchBox = true;
      } else if (typeable && /pin ?code|pincode|postal|post ?code|zip|delivery/.test(words)) {
        item.isPostalCodeBox = true;
      }
    }
    if (kind === 'select') {
      item.options = [...element.options].map((option) => clean(option.textContent)).slice(0, 50);
    }
    elements.push(item);
  }

  const isProductSchema = (node) => {
    if (!node || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some(isProductSchema);
    const type = node['@type'];
    if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) return true;
    return isProductSchema(node['@graph']);
  };
  let schemaProduct = false;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      if (isProductSchema(JSON.parse(script.textContent || ''))) schemaProduct = true;
    } catch {}
  }
  const ogProduct = /product/i.test(
    document.querySelector('meta[property="og:type"]')?.getAttribute('content') || '',
  );

  const text = (document.body?.innerText || '')
    .replace(/[ \\t]+/g, ' ')
    .replace(/\\n\\s*\\n\\s*\\n+/g, '\\n\\n')
    .trim()
    .slice(0, maxTextChars);

  return { title: document.title, text, elements, declaresProduct: schemaProduct || ogProduct };
})`;

type Collected = {
  title: string;
  text: string;
  elements: PageElement[];
  declaresProduct: boolean;
};

// Reads the page as the shopper sees it now, and numbers its elements for the next action.
export async function readPageView(page: Page): Promise<PageView> {
  const collected = (await page.evaluate(
    `${collectScript}(${JSON.stringify({ maxTextChars, maxElements })})`,
  )) as Collected;
  const url = page.url();

  return {
    url,
    title: collected.title,
    text: collected.text,
    elements: collected.elements,
    isProduct: collected.declaresProduct || productPath.test(new URL(url).pathname),
  };
}
