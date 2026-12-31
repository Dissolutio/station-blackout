# Decisions

- npm workspaces keep the browser application and shared simulation in one
  repository. The shared package is independent of browser rendering and audio.
- TypeScript runs in strict mode. Vite builds with relative asset
  paths so one build works on Netlify and GitHub Pages.
- Each run uses a random seed chosen by the web app; the simulation stays
  deterministic for that seed. Restarting mid-run keeps the map.
- Scans, status and phase changes interrupt speech. At most one routine message
  waits, and collisions are spoken only when game audio is off.
- Vitest covers simulation and unit behavior; Playwright runs browser tests in
  Chromium, including automated accessibility checks with axe. Automated checks
  complement, rather than replace, assistive-technology playtesting.
- npm is configured not to create a lockfile. CI installs, then typechecks, lints, tests, builds,
  and runs the browser suite. Direct dependency versions are fixed in manifests;
  transitive resolutions can still change.
