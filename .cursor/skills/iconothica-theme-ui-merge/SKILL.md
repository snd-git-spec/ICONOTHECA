---
name: iconothica-theme-ui-merge
description: Consolidates Iconothica UI theme buttons via MERGE_INTO—child keys hidden from the UI while terms still merge into parents through theme-term-pool. Use when merging themes, fewer buttons, hiding a theme key, parent/child UI structure, or following the theme UI merge checklist.
disable-model-invocation: true
---

# Iconothica theme UI merge (`MERGE_INTO`)

## Source of truth

Edit **`src/config/build-parts/merge-into.js`** only (extracted from the theme build; do not scatter duplicate maps).

Read the file header **verbatim** before adding rows:

- **Key** = theme to **hide** from the UI.
- **Value** = **parent** theme key whose catalogue button stays visible.
- **RULE:** No individual artist/person names as UI buttons—those belong as **terms** inside broader themes.

## Behaviour

- Hidden children **remain** in backend `THEMES` for search quality.
- **`src/config/theme-term-pool.js`** unions each parent’s terms and anchors with every child mapped into that parent (transitive), so selecting the parent still queries merged vocabulary.

## Checklist

Large ordered checklist (sections A–…): **[docs/THEME-UI-MERGE-CHECKLIST.md](../../../docs/THEME-UI-MERGE-CHECKLIST.md)**.

- Add each `childKey: 'parentKey',` once—**no duplicate child keys** anywhere in `MERGE_INTO`.
- Keep blocks grouped under the comment sections in `merge-into.js`; sort alphabetically within a block when the file already does.

## After edits

```bash
node build-themes.js
```

Smoke-test the UI: parent button present, child button absent, search still returns plausible results for the parent.

For general theme build rules, use **iconothica-project**.
