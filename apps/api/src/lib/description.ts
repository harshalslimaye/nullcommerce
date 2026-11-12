// Puts a simulated shopper together from the facts drawn in code and what the model wrote. Code
// builds the description, so its headings are the same for everyone and its facts are the saved ones.
import {
  type DeviceType,
  occupationPhrase,
  type Persona,
  type PersonaFacts,
  type PersonaWriterOutput,
  personaSchema,
  type Template,
} from '@nullcommerce/shared';

const maritalPhrases: Record<Template['marital_status'], string> = {
  married: "You're married",
  separated: "You're separated",
  divorced: "You're divorced",
  widowed: "You're widowed",
  never_married: "You're single",
};

const incomePhrases: Record<Template['income_level'], string> = {
  low: 'low',
  lower_middle: 'lower middle',
  middle: 'middle',
  upper_middle: 'upper middle',
  high: 'high',
};

const devicePhrases: Record<DeviceType, string> = {
  mobile: 'phone',
  desktop: 'computer',
};

const childrenPhrase = (children: number) => {
  if (children === 0) return 'no children';
  return children === 1 ? 'one child' : `${children} children`;
};

// "an 18-year-old" and "an 80-year-old", but "a 34-year-old". Shoppers are adults, so 11 cannot occur.
const aged = (age: number) =>
  `${age === 18 || (age >= 80 && age < 90) ? 'an' : 'a'} ${age}-year-old`;

// "Kochi, Kerala (682001)", or without the region where there is none.
const place = ({ city, region, zip }: PersonaFacts['identity']) =>
  `${region ? `${city}, ${region}` : city} (${zip})`;

const opening = ({ identity, digital_behavior }: PersonaFacts) =>
  [
    `You are ${identity.name}, ${aged(identity.age)} ${occupationPhrase(identity.occupation)} living in ${place(identity)}.`,
    `${maritalPhrases[identity.marital_status]} with ${childrenPhrase(identity.children)}, and your household income is ${incomePhrases[identity.income_level]}.`,
    `You shop online on your ${devicePhrases[digital_behavior.device_type]}.`,
    'You are not an assistant and not a tester.',
  ].join(' ');

// The document to save and its Markdown description. Throws when the result breaks personaSchema, so
// only a valid persona is ever saved.
export function buildPersona(
  facts: PersonaFacts,
  output: PersonaWriterOutput,
): { persona: Persona; description: string } {
  const persona = personaSchema.parse({
    ...facts,
    mission: {
      ...facts.mission,
      product_preferences: output.product_preferences,
      constraints: output.constraints,
    },
    past_experiences: output.past_experiences,
  });

  const description = [
    opening(facts),
    `## About you\n\n${output.about_you}`,
    `## How you shop\n\n${output.how_you_shop}`,
  ].join('\n\n');

  return { persona, description };
}
