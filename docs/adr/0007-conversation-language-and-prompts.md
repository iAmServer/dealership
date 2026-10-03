# ADR-0007: Conversation language and prompt authoring

- Status: Accepted
- Stage: 4.1

## Context

Customers write in English or Canadian French and may switch mid-conversation (SPEC §46). Dealership
documents come in either language, and retrieval is cross-lingual. We need replies that are always in the
customer's language. Prompts also have to stay maintainable and traceable, so we can tell which wording
produced an answer.

## Decision

1. **The conversation's language lives in the agent state (`locale`).** `resolveConversationLocale`
   applies three rules:
   - the first message sets it;
   - a later message clearly in the other language switches it;
   - a message that can't be told apart ("ok", a VIN, an emoji) keeps the current one.

   When the first message gives no clue, the page/browser language is used, then the dealership default.
   Short chat messages use a small chat vocabulary on top of the document detector. Words shared by both
   languages are left out.

2. **System prompts are written in English**, with an explicit reply-language instruction
   (`languageInstruction(locale)`). For French this means Canadian French: Québec/Acadian vocabulary,
   `1 234,56 $`, `14 h 30`, _vous_ by default, and brand and model names untranslated. The model is told to
   answer in that language whatever language the retrieved documents are in. We don't maintain one prompt per
   language, because two copies drift apart.
3. **Prompts are versioned and immutable.** `PROMPTS` in `packages/ai/src/prompts/library.ts` holds every
   published `(id, version)`. Runs record `id@vN`. A test pins each version's text hash, so editing a
   published version fails CI: a change means adding a version. Placeholders must all be supplied; a missing
   one throws instead of sending `{name}` to the model.
4. **Tools return codes and data, not sentences** (SPEC §46). The agent writes the text in `locale`.

## Consequences

- Language detection is heuristic. A one-word message in an unexpected language may keep the previous
  language for one turn. That is acceptable because the next clear message switches it.
- Scenario tests (Stage 4.3) run every scenario in both languages plus a mid-conversation switch, which
  covers prompt regressions in French.
- Old runs can be replayed with the exact prompt version they used (`getPrompt(id, version)`).
