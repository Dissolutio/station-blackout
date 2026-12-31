# Repository guidance

- Use npm workspaces from the root: `npm install`, `npm run dev`,
  `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and
  `npm run test:e2e` (install Chromium with `npx playwright install chromium`).
- Keep simulation logic deterministic and exclusively in `packages/shared`,
  independent of browser APIs, rendering, and audio playback.
- Preserve spatial audio, keyboard, screen-reader, and audio-only access when
  changing the web application. Verify changes with unit and browser tests.
- Do not commit generated output, dependencies, or credentials.
