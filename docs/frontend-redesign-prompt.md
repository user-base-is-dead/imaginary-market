# Prompt: frontend-only redesign of imaginary (copy everything below the line)

---

You are a senior frontend engineer and product designer. Redesign the **look and feel** of my marketplace web app "imaginary" (a G2G-style marketplace for digital goods: game top-ups, gift cards, game keys, accounts, subscriptions). Make it feel **soft, smooth, calm and classic**, like a mature product used by millions. It must not look AI-generated or like a template.

## Hard rules (do not break these)

1. **Frontend only.** Change only files in `frontend/src/` that are `.css` or React `.tsx` **presentation** code.
2. **Do not touch:**
   - `backend/` (anything at all);
   - `frontend/src/api/` (`index.ts`, `types.ts`);
   - `frontend/src/state/`;
   - `frontend/src/lib/` (except purely visual helpers);
   - routes in `App.tsx`;
   - `admin-server.ts`, `render.tsx`, `vite.config.*`, `package.json`.
3. **Do not change behaviour:**
   - Keep every route, every API call, every prop name, every form field and its validation, every `aria-*` attribute, and every translation string `t(en, hi, zh)`.
   - You may wrap or restyle markup. You may not remove features.
4. **No new runtime dependencies.** No UI kits, no Tailwind, no animation libraries. Plain CSS, with custom properties in `src/styles/tokens.css`.
5. **Keep the 3 languages working:** English, Hindi (Devanagari) and Chinese. Text gets longer in Hindi, so layouts must not break or overflow.
6. **Keep the admin panel** (`src/admin/`) working. Restyle it only through its own CSS, in the same visual language.
7. Work file by file. After each file, the app must still compile:
   ```powershell
   npx tsc --noEmit
   ```

## Design direction

Take ideas (layout patterns, spacing, hierarchy, interaction details, **not logos, brand names, artwork or exact copy**) from:

- **G2G and Eneba**: marketplace structure.
  - A compact header with a big search.
  - Category mega-menu.
  - Offer cards that show seller name, rating, delivery time and price clearly.
  - Seller and store pages.
- **Airbnb and Etsy**: softness.
  - Warm whites, generous spacing, rounded cards (12–18px).
  - Subtle shadows that appear on hover.
  - Calm typography.
- **Stripe and Linear**: polish.
  - Crisp 1px borders, precise alignment, restrained colour.
  - Beautiful focus states, smooth 150–250ms transitions.
- **Shopify admin (Polaris)**: for the admin panel. Clear tables, quiet chrome, obvious primary actions.

### Colour

Already set in `src/styles/tokens.css`. Refine it, but keep the idea:

- **Background:** warm paper `#f6f4f0`. **Surfaces:** white. **Text:** warm charcoal `#1f1d1a`. **Lines:** `#ebe6de`.
- **One accent:** calm terracotta `--ember-500 #d9622b`, used **only** for primary actions, prices on sale and the active state.
- **Green** only for "verified" and "delivered". **Red** only for errors.
- **No blue anywhere**, and no neon, no purple, no rainbow gradients.
- **Gradients:** none, except image fades and loading skeletons.
- **Dark mode is optional.** If you add it, base it on `prefers-color-scheme` and tokens only.

### Typography

- Inter (already loaded). Base 15px, line-height 1.5.
- Headings 600–650 weight, letter-spacing −0.01 to −0.02em.
- Numbers use `tabular-nums`.
- Never more than 3 font sizes in one card.

### Shape and motion

- **Radius:** 10px for controls, 14px for cards, 18px for large panels and banners.
- **Shadows:** almost none at rest. A soft lift on hover:
  - `transform: translateY(-2px)`;
  - shadow from `--shadow-2`.
- **Transitions:**
  - 150–250ms, `cubic-bezier(0.2, 0.8, 0.2, 1)`;
  - only animate `transform` and `opacity`;
  - respect `prefers-reduced-motion`.

## What to redesign (in this order)

1. **Header** (`components/Header.tsx` and `.css`)
   - Logo, then a big search with the scope menu (All / Products / Stores / Users), then compact icon actions (currency, Sell, Chat, Sign in, Wishlist, Cart).
   - Sticky header, with a hairline bottom border and a soft shadow after scrolling.
   - Category bar: "All categories" mega-menu button, then Following, Most purchased, then a one-line scrollable row of categories. **It must scale to 100+ categories.**
   - Keep the existing components; restyle them.
2. **Product card** (`components/ProductCard.*`)
   - G2G/Eneba-style offer card:
     - image on a calm neutral stage;
     - title (2 lines max);
     - seller line (store name, verified tick, rating);
     - delivery badge (Instant / time);
     - price block with MRP crossed out and discount %.
   - **Equal heights in a grid.** No layout shift when images load: fix the aspect ratio.
3. **Home** (`pages/Home.*`, `components/Hero.*`, `components/Rail.*`)
   - **Banner:** keep the fixed height the admin sets. Polish the arrows, dots and text block.
   - **Shelves:** a clear title, a "See all" link, horizontal scroll with snap, and arrow buttons on desktop.
4. **Listing and search** (`pages/Listing.*`, `pages/SearchResults.*`)
   - A clean filter sidebar with collapsible groups, a sticky sort bar, and filter chips.
   - On mobile, filters open in a bottom sheet.
5. **Product page** (`pages/Product.*`)
   - Variant picker as selectable tiles.
   - A sticky buy box on desktop and a sticky bottom bar on mobile.
   - Seller card with a Follow link.
   - Reviews.
6. **Store page and user page** (`pages/StorePage.*`, `pages/UserPage.*`)
   - A profile header with a flat cover, avatar, stats row, and Follow button.
   - Then tabs: Offers / Reviews / About.
7. **Global chat** (`pages/Chat.*`): Discord-like but calm.
   - Server list on the left.
   - Messages grouped by author.
   - Store posts marked with a small "Store" tag.
8. **Support widget** (`components/SupportChat.*`)
   - An Intercom-like floating panel: smooth open animation, a readable bubble style, an unread badge.
9. **Seller Center** (`pages/Sell.*`): G2G seller-dashboard feel.
   - A sidebar.
   - Clean forms with section cards.
   - A sticky Save draft / Publish / Cancel bar.
10. **Auth, cart, account, orders**: consistent forms, clear empty states and friendly errors.
11. **Footer:** 4 columns, showing only the first 8 categories plus "All categories →". Language and currency switchers.
12. **Admin panel** (`src/admin/*.css`): the same tokens, denser tables, quiet sidebar, one primary button per screen.

## Performance (it must stay fast with thousands of users)

- **Code splitting.** Use `React.lazy` + `Suspense` for heavy pages: admin, Chat, Seller Center, Product editor, analytics charts. Keep the first load small.
  - This is the one allowed edit to `App.tsx`: wrapping existing route elements in lazy imports. Paths and props stay unchanged.
- **Images.**
  - `loading="lazy"` and `decoding="async"`.
  - Explicit `width`/`height` or `aspect-ratio`.
  - `fetchpriority="high"` only for the first banner image.
- **No layout shift.** Reserve space for images, banners, skeletons and fonts (`font-display: swap` is already set).
- **Long lists:**
  - render at most ~60 chat messages and grow upward on demand;
  - avoid re-rendering whole lists on each poll: give stable `key`s and `React.memo` the item components.
- **CSS:**
  - no huge box-shadows on many elements;
  - no `filter: blur` or `backdrop-filter` on scrolling content;
  - use `content-visibility: auto` for long below-the-fold sections.
- **Polling** in chat and support already pauses when the tab is hidden. Keep it that way.
- **Targets:** Lighthouse Performance ≥ 90 and CLS < 0.05 on the home page (mobile).

## Accessibility

- Contrast: AA at minimum.
- Visible focus rings using `--focus`.
- Every interactive element reachable by keyboard.
- Keep the existing `aria-*` attributes and roles.
- Touch targets at least 40px.

## How to deliver

- Go section by section, in the order above.
- For each section, show:
  1. the full new contents of every changed file;
  2. a one-line summary of what changed visually.
- Don't rename or move files. Don't delete exports other files import.
- If something needs a non-visual change, **stop and ask me** instead of doing it.
