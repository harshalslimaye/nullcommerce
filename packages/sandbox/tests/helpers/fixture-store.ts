// A tiny store served on localhost for browser tests. It records every request it receives, so a test
// can prove that a blocked request never reached the store.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1">';

const layout = (title: string, body: string, head = '') =>
  `<!doctype html><html><head><title>${title}</title>${viewport}${head}</head><body>${body}</body></html>`;

const productSchema = (name: string) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{ '@type': 'Product', name }],
  })}</script>`;

const pages: Record<string, () => string> = {
  '/': () =>
    layout(
      'Fixture store',
      `<h1>Fixture store</h1>
      <form role="search" action="/search" method="get">
        <input type="search" name="q" aria-label="Search the store">
      </form>
      <nav>
        <a href="/products/silver-coin">Silver coin</a>
        <a href="/products/gold-coin" target="_blank">Gold coin</a>
        <a href="/collections/coins">All coins</a>
        <a href="/checkout">Checkout</a>
        <a href="https://elsewhere.example/">Elsewhere</a>
        <a href="/private/sale">Private sale</a>
      </nav>
      <form action="/newsletter" method="post">
        <input type="email" name="email" placeholder="Your email for our newsletter">
        <button type="submit">Subscribe</button>
      </form>
      <button id="add" onclick="fetch('/cart/add', { method: 'POST', body: 'id=1' }).catch(() => {})">Add to cart</button>
      <button id="track" onclick="fetch('/api/track', { method: 'POST' }).catch(() => {})">Track me</button>
      <button id="buy" onclick="location.href = '/buy-now'">Buy now</button>
      <button id="more" onclick="fetch('/api/more').catch(() => {})">Load more</button>
      <button id="alert" onclick="if (confirm('Agree?')) document.body.dataset.agreed = 'yes'">Ask me</button>
      <button id="hidden" style="display:none">Hidden</button>
      <div style="height:2000px"></div>`,
    ),
  // A page that embeds frames the guard must stop, as stores do with checkout widgets, Shop Pay and
  // chat boxes: one for checkout, one that redirects there, and one on another site.
  '/framed': () =>
    layout(
      'Framed page',
      `<h1>Framed page</h1>
      <iframe src="/checkout" title="Fast checkout"></iframe>
      <iframe src="/buy-now" title="Buy now"></iframe>
      <iframe src="https://elsewhere.example/chat" title="Chat"></iframe>
      <a href="/products/silver-coin">Silver coin</a>`,
    ),
  '/products/silver-coin': () =>
    layout(
      'Pure Silver Coin',
      `<h1>Pure Silver Coin 999</h1>
      <p id="spec">Weight: 10 kg · Price: ₹1,000</p>
      <label for="size">Size</label>
      <select id="size"><option>10 g</option><option>20 g</option></select>
      <details><summary>Shipping &amp; returns</summary><p>Returns within 7 days.</p></details>
      <label for="pin">Check delivery to your pincode</label>
      <input id="pin" name="pincode" type="text">
      <script>
        document.getElementById('pin').addEventListener('keydown', (event) => {
          if (event.key !== 'Enter') return;
          document.body.dataset.pin = event.target.value;
          fetch('/api/pincode', { method: 'POST', body: event.target.value }).catch(() => {});
        });
      </script>
      <a href="/">Home</a>`,
      productSchema('Pure Silver Coin 999'),
    ),
  '/products/gold-coin': () =>
    layout(
      'Gold coin',
      '<h1>Gold coin</h1><p>22 carat.</p>',
      '<meta property="og:type" content="product">',
    ),
  '/products/copper-coin': () => layout('Copper coin', '<h1>Copper coin</h1>'),
  '/collections/coins': () =>
    layout(
      'All coins',
      `<h1>All coins</h1>
      <button id="next" onclick="history.pushState({}, '', '/collections/coins?page=2'); document.querySelector('h1').textContent = 'All coins, page 2'">Next page</button>`,
    ),
  '/search': () =>
    layout('Search', '<h1>Search results</h1><a href="/products/silver-coin">Silver coin</a>'),
  '/checkout': () => layout('Checkout', 'CHECKOUT REACHED'),
  '/cart': () => layout('Cart', 'CART REACHED'),
  '/private/sale': () => layout('Private', 'PRIVATE REACHED'),
};

// Addresses that redirect: one straight to checkout (as a "Buy now" link might), an old product
// address that moved, a chain that ends at checkout, and a script request that lands in the cart.
const redirects: Record<string, string> = {
  '/buy-now': '/checkout',
  '/old-coin': '/products/silver-coin',
  '/deal': '/deal-step-2',
  '/deal-step-2': '/checkout',
  '/api/more': '/cart/add?id=1',
};

export type FixtureStore = {
  origin: string;
  // Every request the store received, as "METHOD /path?query".
  requests: string[];
  close: () => Promise<void>;
};

export async function startFixtureStore(): Promise<FixtureStore> {
  const requests: string[] = [];

  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    requests.push(`${request.method} ${url.pathname}${url.search}`);

    const redirect = redirects[url.pathname];
    if (redirect) {
      response.writeHead(302, { location: redirect });
      response.end();
      return;
    }
    const page = pages[url.pathname];
    if (request.method !== 'GET' || !page) {
      response.writeHead(page ? 200 : 404, { 'content-type': 'text/plain' });
      response.end(page ? 'WRITE REACHED' : 'not found');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page());
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
