# Decisions

- npm workspaces keep the browser application and shared simulation in one
  repository. The shared package is independent of browser rendering and audio.
- TypeScript runs in strict mode. Vite builds the browser application for the
  GitHub Pages path `/station-blackout/`; its development server uses `/`.
- Vitest covers simulation and unit behavior; Playwright runs browser tests in
  Chromium, including automated accessibility checks with axe. Automated checks
  complement, rather than replace, assistive-technology playtesting.
- npm is configured not to create a lockfile. CI installs, then typechecks, lints, tests, builds,
  and runs the browser suite. Direct dependency versions are fixed in manifests;
  transitive resolutions can still change.
