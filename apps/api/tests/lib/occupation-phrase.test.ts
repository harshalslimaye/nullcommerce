import { expect, test } from 'bun:test';
import { occupationPhrase } from '../../src/lib/occupation-phrase';
import phrases from '../../src/lib/occupation-phrases.json';

test.each([
  ['Registered nurses', 'registered nurse'],
  ['retired', 'retiree'],
  ['software_engineer', 'software engineer'],
  ['Other life, physical, and social science technicians', 'science technician'],
])('reads %s as %s', (occupation, phrase) => {
  expect(occupationPhrase(occupation)).toBe(phrase);
});

test('uses "person" when there is no occupation', () => {
  expect(occupationPhrase(null)).toBe('person');
});

test('tidies an occupation missing from the file', () => {
  expect(occupationPhrase('Space_Pilot')).toBe('space pilot');
});

test('does not treat an object property as an occupation', () => {
  expect(occupationPhrase('constructor')).toBe('constructor');
});

test('every phrase is short and has no punctuation beyond hyphens', () => {
  for (const phrase of Object.values(phrases)) {
    expect(phrase).toMatch(/^[A-Za-z0-9 -]{1,45}$/);
  }
});
