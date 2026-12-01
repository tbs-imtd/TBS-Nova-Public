# Nova Localization Guide

Nova is bilingual by requirement and ships **only English (`en`) and French (`fr`)** — Canada's
two official languages. There is no automated translation service (Locize) in Nova; French is
maintained manually alongside English.

## Editing translations

Translation strings live in:

- `client/src/locales/en/translation.json`
- `client/src/locales/fr/translation.json`

These files are bundled at build time via `client/src/locales/i18n.ts` (no runtime translation
service). A change takes effect on the next build.

### Rules

1. **Always edit EN and FR together.** Every new or changed key must be added to BOTH
   `en/translation.json` and `fr/translation.json` in the same change — never EN-only.
2. **Keep keys at the same position** in both files so they stay easy to diff.
3. **Use semantic key prefixes** (`com_ui_`, `com_nav_`, `com_assistants_`, etc.).
4. **Mention FR edits in your PR** so reviewers can verify the wording.

All user-facing text must go through `useLocalize()` — never hardcode strings in components.

## Language selector

The UI language picker is intentionally limited to English and French in
`client/src/components/Nav/SettingsTabs/General/General.tsx`:

```typescript
const languageOptions = [
  { value: 'en-US', label: localize('com_nav_lang_english') },
  { value: 'fr-FR', label: localize('com_nav_lang_french') },
];
```

Do not add other languages unless a bilingual requirement changes. Re-introducing additional
locales would also require restoring their `client/src/locales/<code>/translation.json` files and
the corresponding imports/entries in `i18n.ts`.

## Testing

EN/FR parity is enforced by the specs in this folder
(`Translation.spec.ts`, `LocalizedContentParity.spec.ts`, and
`__tests__/adminModelTranslations.spec.ts`). Run the client test suite after editing translations.

After changes:

1. Build the client.
2. Navigate to **Settings → General**.
3. Verify the dropdown shows only English and French and that switching updates the UI.
