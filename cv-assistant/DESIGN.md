# Design

A calm working tool. Tokens are in `src/app/globals.css`; use them rather than new colours.

| Part | Rule |
|---|---|
| Type | Fraunces (`font-display`) for the page title only. Manrope for everything else. No uppercase or letter-spaced labels, and no small label above a heading. |
| Colour | Warm off-white page, white panels, one blue for the main action and the current place. Yellow, green and red are for status only. Text is at least 4.5:1. |
| Surfaces | `panel` for a group, `surface-subtle` for a row inside it. Solid fills and thin borders. No gradients or glass, and no panel inside a panel inside a panel. |
| Shape | 12 px corners on controls, 16 px on panels, pills for status chips. |
| Controls | At least 44 px high. One `button-primary` per group; the rest are `button-secondary` or `button-quiet`. |
| Page | `ModuleShell` with `title`, `description` and `actions`. Sidebar from 1024 px, menu below it. |
| Motion | 150 to 250 ms, on opacity and position. None when the system asks for reduced motion. |
| States | Every list has an empty state that offers the next step. Every slow action says what it is doing. An error says how to recover, and keeps the earlier result. |

Check changes at 1440 and 390 px, in light and dark.
