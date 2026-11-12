// The occupation as it reads after "a 34-year-old", because occupations in `templates` are in many
// forms, such as `Registered nurses` and `retired`. The phrases were written once and reviewed, so a
// model never rewords this fact and the same occupation always reads the same. Shared, so the web
// app shows a shopper's occupation in the same words as their description.
import phrases from './occupation-phrases.json';

const lookup = new Map(Object.entries(phrases));

// An occupation missing from the file, say from a new template dataset, still reads acceptably.
export const occupationPhrase = (occupation: string | null) => {
  if (occupation === null) return 'person';
  return lookup.get(occupation) ?? occupation.replaceAll('_', ' ').toLowerCase();
};
