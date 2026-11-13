// How we identify ourselves to stores. The token is what a store names in robots.txt to allow or
// block us. The scan's fetcher sends `botUserAgent` as its whole user agent; the shopper's browser
// adds it to the emulated device's, so a store can always tell a simulated shopper from a real one.
export const botUserAgentToken = 'NullCommerceBot';
export const botUserAgent = `${botUserAgentToken}/1.0`;
