# Security

## Reporting a vulnerability

Please report it privately through GitHub: [report a vulnerability](https://github.com/mikegoforth/workbench/security/advisories/new) (the repository's **Security** tab → **Report a vulnerability**). Don't open a public issue.

Include what's affected (desktop app, `npm run dev`, or the release process), the version, and steps to reproduce.

## Supported versions

Only the latest release gets fixes. The desktop app checks for updates at launch and every 4 hours.

## How Workbench protects your machine

Workbench runs commands on your computer (git, npm scripts, Docker), so its API is locked down:

- **Local only.** The server listens on `127.0.0.1` only (the desktop app on a random port; `npm run dev` and `npm start` on 3210), so nothing on your network can reach it. It also refuses requests whose `Host` isn't a loopback name, which blocks DNS-rebinding pages. That check alone wouldn't stop another machine, which can send any `Host` it likes: the loopback address does.
- **Only its own window.** In the desktop app, a random secret made at each launch must accompany every API request, so other programs on the computer can't use the API.
- **No cross-site writes.** Writes must send `Content-Type: application/json`, which a cross-site page can't do without a CORS preflight that's never approved. This is checked for every API request before it reaches a route, so a new route can't forget it, and again in each route.
- **No arbitrary paths or commands.** Project names must be projects Workbench listed from your project folders (the main one and any you added in Preferences, which must be existing folders that neither sit inside nor hold another), file paths must resolve (through symlinks) inside the project, and commands run with fixed arguments, never through a shell. A lint rule fails the build on any way of running one through a shell (`exec`, `execSync`, or a `shell` option).
- **Every route checked, on every change.** A test finds every API route and calls each one as another host, and without the desktop app's secret, and calls each write without JSON. It fails unless every request is refused before the route does anything, with commands switched off so a route that ran one first fails rather than running it.
- **Path checks tested against any input.** On every change, property-based tests (fast-check) run thousands of generated paths and project names through those checks: parent steps, both separators, drive and UNC prefixes, symlinks and arbitrary Unicode. They fail if any resolves outside the project or the project folders.
- **Untampered app.** Electron fuses disable `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect`, and Electron verifies `app.asar` before loading it. The server's files are checked against SHA-256s recorded at build time at every launch.
- **Verifiable releases.** Each release has `SHA256SUMS`, and a build-provenance attestation when the repository is public:

  ```bash
  gh attestation verify workbench-<version>-arm64.dmg --repo <owner>/<repo>
  ```

  Releases after 0.1.4 also attach the attestation as `workbench-<version>.intoto.jsonl`; add `--bundle workbench-<version>.intoto.jsonl` to check against that file instead of GitHub's copy.

## How it's built

- **CI before merging.** Lint, typecheck, the tests and `npm audit` have to pass on every pull request, and the packaged app has to start on macOS, Linux and Windows, before anything merges to `main`.
- **Locked-down workflows.** Workflows can use only GitHub's own actions and OpenSSF Scorecard's, each pinned to an exact commit, with read-only tokens by default.
- **Scanning.** CodeQL scans every change, Dependabot sends security updates, and secret scanning blocks pushed credentials.
- **Graded in public.** [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/mikegoforth/workbench) checks these practices weekly, and the project holds the [OpenSSF Best Practices](https://www.bestpractices.dev/projects/16546) passing badge.

Dependencies and where their security fixes are announced: [REQUIREMENTS.md](REQUIREMENTS.md).
