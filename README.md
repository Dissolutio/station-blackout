# Station Blackout

A browser game about piloting a mouse-suit through a space station, finding
hissing coolant leaks by ear, and sealing them before integrity reaches zero.

## Play

The station has a central hub and four halls leading to Hydroponics, Reactor,
Bio-Lab, and Comms. During 45 seconds of preparation, collect upgrades by
holding **E** for two seconds. After a ten-second klaxon, locate leaks by sound
and hold **E** for three seconds while facing one nearby to seal it. Seal every
leak or keep integrity above zero until the 120-second emergency ends. Practice
mode offers an untimed single leak.

| Key | Action |
| --- | --- |
| W / S | Move forward / backward |
| A / D | Turn (or strafe if enabled in Settings) |
| Space | Scan |
| E | Hold to interact |
| C | Communicator |
| T | Status |
| R | Repeat |
| Escape | Pause |
| Enter | During a run: restart the same map. After a run: start a new map |

The menu's **Learn Sounds** introduces the cues. Settings include individual
audio levels, visual view, reduced motion, screen-reader announcements, spoken
announcements, and optional strafing. Runs and their statistics can be exported
as JSON. Each leak includes `timeToFind` and `timeToSeal` in seconds since it
opened (`null` if not yet found or sealed), alongside the run timestamps.

## Development

Use Node.js 22.12 or later and npm. From the repository root:

```sh
npm install
npm run dev
```

Open the URL printed by Vite. The web application is in `apps/web-portal`;
the deterministic simulation is in `packages/shared`.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The end-to-end suite uses Chromium and axe accessibility checks. On Linux,
`npx playwright install --with-deps chromium` also installs browser system
dependencies. See [the playtest guide](docs/PLAYTEST.md) and
[architecture decisions](docs/DECISIONS.md).

For developer tools, open the app with `?dev=1` in its URL. The menu exposes
seed and time-scale controls (leave the seed blank for a new map each run); during a run, the tools offer phase skipping,
live numeric tuning, JSON copy/paste and reset, and a debug map.

## Deployment

GitHub Pages is built and deployed by the Pages workflow on pushes to the
repository's default branch, or by manually running the workflow on that
branch. Set the repository's Pages source to **GitHub Actions**.

For Netlify, import the repository; `netlify.toml` supplies the build settings.
Builds use relative asset paths, so the same output works on either host.

## Later

The following are future ideas, not features of this browser prototype:
networking, a server, Roblox/Luau, login, chat, zero-G, vents, vertical levels,
cleaner bots, shops, currencies, saved progression, country radios, other
emergencies, and touch controls.
