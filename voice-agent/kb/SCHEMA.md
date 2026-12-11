# Aarogya clinical knowledge base: shape

The voice agent uses this as a reference for **which question to ask next**. Nothing in it is spoken as written. Every point says **why its answer matters**, so the agent can pick the question whose answer changes the most. The order of priority is:

1. **Safety:** could the answer mean this needs urgent care?
2. **Routing:** would the answer change which kind of doctor is right?
3. **The doctor's picture:** what the doctor needs in order to begin.

Two kinds of entry, one JSON file each under `kb/build/`. `server/kb_build.mjs` merges them into `kb/clinical_kb.json`.

## Complaint guide (`kind: "complaint"`)

```json
{
  "kind": "complaint",
  "id": "abdominal_pain",                      // snake_case, unique
  "complaint": "Stomach or abdominal pain",
  "people_say": ["pet dard", "pet mein dard", "vayiru vali", "hotte novu", "kadupu noppi", "gas pain"],  // how Indians describe it, romanised, any language, plus Indian English
  "usual_departments": ["gastroenterology", "general_medicine"],   // ids from kb/department_routing_kb.json
  "danger_checks": [                           // ask EARLY; a yes means emergency (or same-day care)
    { "ask_about": "pain that is severe and constant with a hard, tight belly", "if_yes": "emergency" },
    { "ask_about": "vomiting blood or black, tarry stools", "if_yes": "emergency" }
  ],
  "history_points": [                          // in the order a careful doctor would usually go
    { "point": "where exactly the pain is, and whether it moves anywhere",
      "why": "upper-middle points to stomach/acid, right lower to appendix, flank to kidney stone; changes department",
      "changes": "routing" },                  // one of: safety | routing | doctor
    { "point": "since when, and whether it came on suddenly or slowly", "why": "...", "changes": "safety" }
  ],
  "switches": [                                // answers that move it to another department or to urgent care
    { "if": "pain in the side or back with burning urine", "then": "urology" },
    { "if": "woman of child-bearing age with a missed period", "then": "gynecology", "note": "ask about pregnancy before routing" }
  ],
  "saved_context_matters": [                   // facts from the person's saved record that change the questions
    "diabetes: ask about vomiting and drowsiness (sugar emergencies can present as belly pain)",
    "on painkillers regularly: ask how often (stomach bleeding risk) — record only, do not advise"
  ],
  "special_groups": {                          // only where it truly changes things
    "child": "...", "pregnant": "...", "older_adult": "...", "diabetic": "..."
  },
  "india_context": "e.g. typhoid and hepatitis A are common causes here; ask about outside food and water; many people take antacids or Eno before coming",
  "sensitive_notes": "",                       // how to ask gently if the topic is embarrassing
  "sources": [ { "title": "...", "url": "https://..." } ]   // pages actually fetched
}
```

## Test guide (`kind: "test"`), for explaining reports

```json
{
  "kind": "test",
  "id": "hba1c",
  "test": "HbA1c",
  "people_say": ["three-month sugar", "HbA1c", "A1c", "teen mahine wali sugar"],
  "what_it_measures": "the average blood sugar over the last two to three months",   // one plain sentence, no jargon
  "how_to_read": "usual adult range and what the labs here print; note that the range printed on the person's own report wins",
  "what_moves_it": "things that can make the value higher or lower that are not disease (e.g. anaemia affects HbA1c)",  // only well-sourced
  "which_doctor": ["diabetes_consultation"],
  "urgent_if": "values at which a doctor should be seen the same day, if a source gives one",
  "useful_questions": [                        // what to ask the person when they bring this report
    { "point": "whether they are a known diabetic and on medicine", "why": "decides diabetes_consultation vs diagnostic_consultation" }
  ],
  "never_say": "the agent cannot say the person has diabetes from this; only the doctor can",
  "sources": [ { "title": "...", "url": "https://..." } ]
}
```

## Rules for writing entries
- Every clinical claim comes from a page you fetched and list in `sources`. Prefer, in order: ICMR Standard Treatment Workflows (stw.icmr.org.in) and Government of India / NCVBDC / MoHFW pages for India-specific points; NICE CKS (cks.nice.org.uk); NHS (nhs.uk); MedlinePlus (medlineplus.gov) for tests; WHO; MSD Manuals. If a page will not load, use the next source; never fill a gap from memory.
- `history_points` are topics, never questions written out. No scripted wording.
- Never include a diagnosis the agent should tell the person, a medicine, or a dose. "Why" may name what a doctor would be weighing (that is the reason the question matters), but it is reference for the agent, not something to say.
- Plain English, short.
- Department ids must come from `kb/department_routing_kb.json`.
