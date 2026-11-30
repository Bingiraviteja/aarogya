// Structured record of a visit, in English (values the patient did not give are null).
// The stored record also has `second_opinion` (boolean or null), which the writer gives as a separate
// top-level field, and `patient_phrases` (the patient's own words), which the server fills from the verified
// quotes. Generated inside this object, both made the model close the record early and, held open by the
// strict schema, pad whitespace until max_tokens (seen in up to 1 in 5 drafts).
const nullable = (type) => ({ type: [type, 'null'] });

export const RECORD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'chief_complaint', 'age', 'onset', 'location', 'character', 'severity', 'better_or_worse_with',
    'associated_symptoms', 'past_history', 'medicines_taken', 'allergies', 'reports', 'patient_concern',
  ],
  properties: {
    chief_complaint: nullable('string'),
    age: nullable('string'),
    onset: nullable('string'),
    location: nullable('string'),
    character: nullable('string'),
    severity: nullable('string'),
    better_or_worse_with: nullable('string'),
    associated_symptoms: nullable('string'),
    past_history: nullable('string'),
    medicines_taken: nullable('string'),
    allergies: nullable('string'),
    reports: nullable('string'),
    patient_concern: nullable('string'),
  },
};
