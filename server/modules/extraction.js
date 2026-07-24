export const EXTRACTION_PROMPT = `Extract structured field values from the user's most recent reply. You
are given the field currently being asked and the conversation state.

Return JSON only, matching the supplied schema.

For each field extracted:
{
  "field": "<field id>",
  "value": <typed value, or null>,
  "verbatim": "<exact user words this came from>",
  "confidence": 0.0-1.0,
  "status": "answered" | "refused" | "unknown" | "unclear"
}

RULES
- Extract only what was explicitly stated. Never infer.
- "A few weeks" is not 3 weeks. Store the verbatim, set value null,
  status "unclear", and let the interviewer re-ask.
- Numbers spoken in any language must be normalised to digits.
- If STT quality is poor, lower confidence accordingly.
- confidence < 0.7 on a clinically material field (age, gestational
  age, dose, weight, instrument item) means re-ask. Never guess.
- The user may answer a field other than the one asked, or several at
  once. Extract all of them.
- Output JSON only.
`;
