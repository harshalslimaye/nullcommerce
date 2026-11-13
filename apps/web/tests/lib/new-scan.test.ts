import { describe, expect, test } from 'vitest';
import { parseStoreAddress, startScanErrorReason } from '../../src/lib/new-scan';

const url = (input: string) => {
  const parsed = parseStoreAddress(input);
  return parsed.ok ? parsed.url : null;
};

describe('parseStoreAddress', () => {
  test('adds https when the scheme is missing', () => {
    expect(url('jaipur.watch')).toBe('https://jaipur.watch/');
    expect(url('www.jaipur.watch/collections/all')).toBe(
      'https://www.jaipur.watch/collections/all',
    );
  });

  test('keeps a typed http or https scheme', () => {
    expect(url('https://jaipur.watch/')).toBe('https://jaipur.watch/');
    expect(url('http://jaipur.watch')).toBe('http://jaipur.watch/');
    expect(url('HTTPS://Jaipur.Watch')).toBe('https://jaipur.watch/');
  });

  test('trims spaces around the address', () => {
    expect(url('  jaipur.watch  ')).toBe('https://jaipur.watch/');
  });

  test('accepts localhost with a port', () => {
    expect(url('http://localhost:4000')).toBe('http://localhost:4000/');
  });

  test('asks for an address when empty', () => {
    expect(parseStoreAddress('   ')).toEqual({ ok: false, reason: "Enter your store's address." });
  });

  test.each([
    ['jaipur watch', "A web address can't contain spaces."],
    ['jaipur', 'Enter a web address, like yourstore.com.'],
    ['ftp://jaipur.watch', 'Enter a web address that starts with https:// or http://.'],
    ['https://user:pass@jaipur.watch', 'Leave out any username or password.'],
    ['https://', 'Enter a web address, like yourstore.com.'],
  ])('rejects %s', (input, reason) => {
    expect(parseStoreAddress(input)).toEqual({ ok: false, reason });
  });
});

describe('startScanErrorReason', () => {
  test("explains the API's errors", () => {
    expect(startScanErrorReason('invalid_request')).toBe(
      "We couldn't use that address. Check it and try again.",
    );
  });

  test('falls back for anything else', () => {
    expect(startScanErrorReason('http_500')).toBe(
      "We couldn't start the scan. Try again in a moment.",
    );
  });
});
