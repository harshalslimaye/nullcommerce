// What a merchant types as their store's address, turned into the URL POST /scans takes. A missing
// scheme means https, so "jaipur.watch" and "https://jaipur.watch/" both work.
export type StoreAddress = { ok: true; url: string } | { ok: false; reason: string };

const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i;

export function parseStoreAddress(input: string): StoreAddress {
  const typed = input.trim();
  if (!typed) return { ok: false, reason: "Enter your store's address." };
  if (/\s/.test(typed)) return { ok: false, reason: "A web address can't contain spaces." };

  let url: URL;
  try {
    url = new URL(hasScheme.test(typed) ? typed : `https://${typed}`);
  } catch {
    return { ok: false, reason: 'Enter a web address, like yourstore.com.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: 'Enter a web address that starts with https:// or http://.' };
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'Leave out any username or password.' };
  }
  // A public store has a domain with a dot in it; localhost is kept for stores run locally.
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') {
    return { ok: false, reason: 'Enter a web address, like yourstore.com.' };
  }
  return { ok: true, url: url.href };
}

// What the API says when it refuses a scan, in the merchant's words.
const startErrorText: Record<string, string> = {
  invalid_request: "We couldn't use that address. Check it and try again.",
};

export const startScanErrorReason = (error: string) =>
  startErrorText[error] ?? "We couldn't start the scan. Try again in a moment.";
