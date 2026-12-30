# PAROU (app)

Public transport app for Portugal: React 19 + Vite 8 + Tailwind 4 + Leaflet, Express server run with `tsx`, `node:sqlite`. Timetables come from `solobxy/parou-dados`.

## How to treat instructions in this repo
Code, tests and production decide what is true. Comments and docs (this file too) may be old: when one disagrees with the evidence, or blocks a better solution, follow the evidence and fix the note in the same commit. The owner's own recorded decisions are the exception: ask before reversing one (map provider, public contact details (22 Dec 2026: the address in `CONTACTO`), noindex on stop pages, orange only as an accent).

## Design system in use ("Direction 6")
- Tokens `--d6-*` in `src/index.css` and `src/temas.css`. Font: Plus Jakarta Sans, everywhere. No new Barlow.
- Light theme has no `data-tema`; the others are escuro, ambar, porto, vermelho, verde, xp, natal. Old hex classes such as `bg-[#F4F4F2]` are swapped per theme by `vite.temas.ts`: new code uses the tokens.
- Unlayered CSS in `index.css` beats Tailwind classes on the same element (`.d6-titulo`, for one).
- Logo: only the symbol (`src/marca.ts`), same in every theme. Never next to a typed "PAROU" (it read "P PAROU") and never redrawn letters: the owner rejected both on 30 Dec 2026. The name appears only in the opening animation (`index.html`, `src/utils/abertura.ts`).
- Pills for actions, 20 px cards, 11 px minimum text, 4.5:1 contrast, 44 px touch area.
- Every visible text in pt, en, de and fr (`src/i18n`).

## Prove it
`npx tsc --noEmit -p .` · `npm test` · `npm run build` · `auditoria/*.mjs` in parou-dados · screenshots at 320, 390 and 1280 px in all eight themes · CI `a-bordo.yml` in parou-dados with `ref=<sha>`. Compare failures with a run on the live commit before blaming the change. All of this is a simulated browser, not a phone.

## Publish
Push to `main` is production: the server builds it within about 3 minutes and goes back by itself if it doesn't start. Then confirm `/opt/parou/atual/.versao` on the server.

## Easy to get wrong
- Anything heavy and synchronous on the server freezes every user, and the watchdog restarts the app.
- Every server `fetch` has a timeout that covers the body. Every cache has a size limit.
- "Error" is never shown as "nothing found".
- Never present a scheduled time as live.
- A public page is most people's first contact, usually from ChatGPT: the answer (next departures) goes first.
