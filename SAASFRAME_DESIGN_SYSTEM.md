# SaaSFrame Design System (`saasframe.io`)

Extracted directly from `https://www.saasframe.io/` production stylesheets (`133eixjepk0p4.css` & `0toth5w97e6by.css`).

---

## 1. Aesthetic Direction & Core Principles
- **Cool Industrial / Precision Studio Neutrality:** Cool-tinted off-white canvas (`#f7f8fa`), crisp `#ffffff` raised cards, soft slate-gray tiles (`#eff1f3`), and deep carbon ink (`#111318`).
- **Tactile Metallic Accents:** Subtle machined-metal gradients (`--steel`, `--chrome`, `--graphite`, `--alu`) and inner bevel highlights (`--edge-raised`, `--edge-sunk`, `--engrave`) used sparingly on primary CTAs, hardware-like pills, and focus frames.
- **Content-First Framing:** Generous outer container (`1360px` max width, `40px` desktop gutter / `16px` mobile gutter), `96px` section rhythm, and crisp `1px` structural hairlines (`#e3e5e9`).

---

## 2. Color Tokens

### Neutral Surfaces & Ink
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--page` / `--bg` | `#f7f8fa` | Primary page canvas |
| `--tile` / `--soft` | `#eff1f3` | Bento tiles, soft pills, search input, footer background |
| `--card` / `--surface` | `#ffffff` | Primary cards, sticky header, raised surfaces |
| `--card-raised` | `#ffffff` | Popovers, mega-menu, floating fragments, toasts |
| `--line` / `--line-2` | `#e3e5e9` | Default `1px` borders and hairlines |
| `--line-mid` | `#cfd2d7` | Hover borders, dotted bento grid dots |
| `--line-strong` | `#7d828b` | High-contrast dividers / active borders |
| `--ink` | `#111318` | Primary headings, primary buttons, active text |
| `--ink-2` / `--text` | `#4c515b` | Body copy, secondary labels, tab text |
| `--ink-3` / `--muted` | `#646973` | Captions, metadata, placeholders |
| `--muted-2` | `#6b7079` | Subtle counters and tertiary metadata |
| `--ink-inverse` | `#ffffff` | Text on dark/graphite/inverse surfaces |
| Dark Plan Surface | `#131416` | Featured dark pricing card (`#26282b` icon wells) |

### Semantic Accents
| Token | Value | Soft Background | Usage |
| :--- | :--- | :--- | :--- |
| `--blue` | `#1f4fd6` | `--blue-soft` (`#e9edf8`) | Focus rings (`2px solid var(--blue)`), search `<mark>` highlights |
| `--green` | `#147046` | `--green-soft` (`#e4f1ea`) | Live status dots (`.tag .dot`), positive indicators |
| `--orange` | `#a84e0b` | `--orange-soft` (`#f8ece2`) | Flow step index badges, warning accents |
| `--violet` | `#3a3e46` | `--violet-soft` (`#e6e8ec`) | Neutral graphite-slate badges |
| `--pink` | `#b2245a` | `--pink-soft` (`#ffe9f1`) | Highlight tags |
| `--red` | `#b4321b` | — | Error states / destructive actions |

### Metallic & Tactile Surface Gradients
```css
--steel: linear-gradient(180deg, #2a2d33, #111318 40%, #5d626c 52%, #24272d 66%, #111318);
--chrome: linear-gradient(180deg, #fff 0%, #eceef1 28%, #a1a6af 49%, #d9dce1 60%, #f6f7f8 76%, #9ea3ac 100%);
--graphite: radial-gradient(120% 140% at 30% 0%, #3a3e46 0%, #1c1e23 50%, #0f1013 100%);
--alu: conic-gradient(from 210deg at 50% 50%, #f5f6f8, #c2c5cb 12%, #eff1f3 25%, #a6aab1 38%, #f7f8fa 50%, #b8bbc2 63%, #edeff2 76%, #a3a7ae 88%, #f5f6f8);
--button-bg: var(--graphite);
--button-edge: #0f1013;
```

---

## 3. Typography

### Font Families
- **Sans (`--font-sans`):** `"Onest Variable", "Onest", system-ui, -apple-system, "Segoe UI", sans-serif` (Variable weight `100 900`)
- **Monospace (`--font-mono`):** `"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace` (Weight `500`, `tabular-nums` on counts)

### Type Scale
| Element / Role | Size | Weight | Line Height | Letter Spacing |
| :--- | :--- | :--- | :--- | :--- |
| **Hero `h1` (`.hero h1`)** | `64px` | `600` | `1.2` | `-0.02em` |
| **Page Head `h1` (`.page-head h1`)** | `40px` | `600` | `44px` | `-0.02em` |
| **Feature Heading / Plan Price** | `40px` | `500`–`600` | `1.2` | `-0.02em` |
| **Section Head `h2`** | `32px` | `500`–`600` | `1.25` | `-0.02em` |
| **Section Title / Prose `h3`** | `24px` | `600` | `1.3` | `-0.02em` |
| **Bento / Feature Card `h3`** | `18px` | `600` | `24px` | `-0.01em` |
| **Hero Subtitle** | `18px` | `400` | `1.55` | `0` |
| **Card Title / Lead Copy** | `16px` | `400`–`500` | `21px`–`24px` | `0` |
| **Base Body (`body`)** | `15px` | `400` | `1.6` | `0` |
| **Chips / Tabs / Small UI** | `14px` | `400`–`500` | `20px` | `0` |
| **Tags / Micro Metadata** | `12px` | `500`–`600` | `16px` | `0` |

> All `h1, h2, h3` apply `text-wrap: balance;` and `-webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;`.

---

## 4. Radii, Elevation & Motion

### Border Radii
| Token | Value | Typical Usage |
| :--- | :--- | :--- |
| `--radius-xs` | `6px` | Tags (`.tag`), micro emojis/icons, small app logos |
| `--radius-sm` | `10px` | Small UI containers, secondary thumbnails |
| `--radius-md` / `--radius` | `14px` | Standard containers, `.frag` floating panels, `.mega-side` |
| `--radius-lg` | `24px` | Large bento cards (`.b4`) |
| `--pill` | `999px` | Pill buttons, search bar (`32px`), status chips (`16px`) |
| Media Thumbnail | `4px` | Screenshot media frames (`.card-media`, `.pat-media`, `.prose img`) |

### Shadows & Bevel Edges
```css
--edge-raised: inset 0 1px 0 #fffffff2, inset 0 -1px 0 #1113180f;
--edge-sunk: inset 0 1px 2px #11131814;
--engrave: 0 1px 0 #ffffffe6;

--shadow-card: 0 1px 2px #1113180f, 0 6px 16px #1113180d;
--shadow-float: 0 2px 4px #1113180d, 0 16px 40px #1113181f;
--shadow-overlay: 0 2px 4px #1113180d, 0 24px 64px #11131838;
--shadow-inset: var(--edge-raised);
```

### Motion & Easing
```css
--ease-spring: cubic-bezier(.34, 1.3, .64, 1);
--dur: .22s;
```
- Bento visuals lift `-4px` on hover using `var(--dur) var(--ease-spring)`.
- Mega menu opens with `@keyframes mega-in`: `opacity: 0; translateY(-4px)` → `none` over `0.14s ease-out`.
- Respects `@media (prefers-reduced-motion: reduce)` by disabling transitions/animations.

---

## 5. Layout, Spacing & Grid System
- **Page Container (`.wrap`):** `max-width: 1360px`, centered with `padding: 0 40px` (`16px` on mobile).
- **Section Rhythm:** `--sp-section: 96px` (`64px` on mobile).
- **Sticky Header (`.site-header`):** `height: 72px`, `#ffffff` background, transparent bottom border that transitions to `1px solid var(--line)` on `.scrolled`; 3-column grid `1fr minmax(0, 410px) 1fr` with `24px` gap.
- **Screen Showcase Grid (`.grid`):** `repeat(3, minmax(0, 1fr))`, `gap: 32px 22px`.
- **Category Grid (`.cat-grid`):** `repeat(3, minmax(0, 1fr))`, `gap: 20px`.
- **UX Pattern Grid (`.pat-grid`):** `repeat(5, minmax(0, 1fr))`, `gap: 32px 20px`.
- **Bento Showcase Grid:** `repeat(3, minmax(0, 1fr))`, `grid-auto-rows: 440px`, `gap: 16px` (`.b4.wide` spans `2` columns).
- **Editorial Prose (`.prose`):** `max-width: 720px`, `16px / 1.6`.
- **Footer (`.site-footer`):** `--soft` (`#eff1f3`) background, `72px` top padding, 4-column grid (`1.4fr 1fr 1fr 1fr`, `40px` gap), oversized brand wordmark at bottom (`max-width: 1300px`).

---

## 6. Core Component Recipes

### Buttons (`.button`)
- **Primary:** `background: var(--ink); color: #fff; border-radius: 8px; padding: 11px 17px; font-weight: 500; line-height: 20px;` (`filter: brightness(1.12)` on hover).
- **Small (`.button.small`):** `padding: 7px 12px; font-size: 14px; border-radius: 8px;`
- **Pill (`.button.pill`):** `border-radius: 999px; padding: 10px 16px; font-size: 15px;`
- **Ghost / Outline:** `background: #fff; color: var(--ink); border: 1px solid var(--line-2);` (`background: var(--soft)` on hover).
- **Soft:** `background: var(--soft); color: var(--muted);`

### Search Input & Keyboard Hint (`.hdr-search`)
- Full-width pill (`height: 48px`, `border-radius: 32px`, `background: var(--soft)`, `border: 0`, `font-size: 14.4px`), `focus` outline `2px solid var(--line)`.
- Right-aligned `.kbd` shortcut cap (`20x20px`, `#eceff0`, `4px` radius, `12px`).

### Tags, Pills & Tabs
- **Tag (`.tag`):** `height: 24px`, `border-radius: 6px`, `padding: 0 8px`, `font: 600 12px/1 var(--font-sans)`, `background: var(--tile)`, `color: var(--ink-2)`. `.tag.outline` adds `#fff` fill + `1px solid var(--line)` + `--shadow-card`.
- **Category Pill (`.pills a`):** `border-radius: 16px`, `padding: 8px 11px`, `background: var(--soft)`, `font-size: 14px`.
- **Tabs (`.tabs`):** `border-radius: 16px`, `padding: 8px 16px`, `1px solid transparent`; active tab sets `border-color: var(--ink-2)`.

### Showcase Cards (`.card`, `.b4`, `.frag`)
- **Screen Card (`.card`):** `16:9` media frame (`border-radius: 4px`, `box-shadow: 0 1px 3px #1113181a, 0 1px 2px #1113180f`, `object-fit: cover; object-position: top`), followed by a `32px` logo + title/meta grid (`padding-top: 12px`).
- **Bento Tile (`.b4`):** `background: var(--tile); border: 1px solid var(--line); border-radius: 24px;` with a masked `16x16px` radial dot-grid backdrop (`radial-gradient(var(--line-mid) 1px, transparent 1px)`).
- **Floating Fragment / Modal Panel (`.frag`, `.toast`):** `background: var(--card-raised); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow-inset), var(--shadow-float); padding: 12px;`.

---

## 7. Quick CSS Tokens Starter Snippet
```css
:root {
  --page: #f7f8fa;
  --tile: #eff1f3;
  --card: #ffffff;
  --line: #e3e5e9;
  --line-mid: #cfd2d7;
  --line-strong: #7d828b;
  --ink: #111318;
  --ink-2: #4c515b;
  --ink-3: #646973;
  --blue: #1f4fd6;
  --blue-soft: #e9edf8;
  --green: #147046;
  --green-soft: #e4f1ea;
  --orange: #a84e0b;
  --orange-soft: #f8ece2;
  --red: #b4321b;
  --radius-xs: 6px;
  --radius-sm: 10px;
  --radius-md: 14px;
  --radius-lg: 24px;
  --shadow-card: 0 1px 2px #1113180f, 0 6px 16px #1113180d;
  --shadow-float: 0 2px 4px #1113180d, 0 16px 40px #1113181f;
  --font-sans: "Onest Variable", "Onest", system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}
```
