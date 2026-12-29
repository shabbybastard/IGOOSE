# IGOOSE Documentation Index

Where each thing is decided. Read the owner of what you are changing, not
everything. When a document and the code disagree, the code and its tests are
right: correct the document.

## The product

The [README](../README.md) is written for someone who uses or hosts IGOOSE,
and it owns the description of the product:

- [The page](../README.md#the-page): what a user sees, the device card, the
  settings, languages and the simulator.
- [Supported models](../README.md#supported-models) and the capability table.
- [USB and Bluetooth](../README.md#usb-and-bluetooth): the two transports,
  their framing and their limitations.
- [Commands](../README.md#commands) and
  [Differences from the CLI](../README.md#differences-from-the-cli): the
  vocabulary every control speaks, and where IGOOSE departs from `iqos_cli`.
- [How it is built](../README.md#how-it-is-built): the layers under `src/`
  and the direction they depend in.
- [Browser support](../README.md#browser-support).

## Contracts

Each contract has one owner. The last column is what fails when it is broken.

| Contract | Owner | Held by |
| --- | --- | --- |
| No network, no inline script, no markup from text | `vite.config.ts` (the policy in the page) | `e2e/release.spec.ts`, `tests/boundaries.test.ts`, `tests/deploy.test.ts` |
| Simulator in every build, including production | `vite.config.ts`, `src/main.ts` | `tests/build.test.ts`, `tests/boundaries.test.ts`, `e2e/release.spec.ts`, `e2e/simulator.spec.ts` |
| Bluetooth and WebHID from one file each; the page from `src/ui/` only | `src/transport/web-bluetooth.ts`, `src/transport/web-hid.ts`, `src/ui/` | `tests/boundaries.test.ts` |
| One runtime dependency, i18next, which brings none of its own | `package.json` | `tests/boundaries.test.ts` |
| Every language has every message, and fonts that hold its characters | `src/i18n/messages/`, `tools/fonts/` | `tests/i18n.test.ts`, `tests/fonts.test.ts` |
| The words in `index.html` are the English dictionary's | `src/i18n/messages/en.ts` | `tests/ui-i18n.test.ts` |
| Frame layout, checksums, command bytes, HID reports | `src/protocol/` | `tests/scp.test.ts`, `tests/protocol.test.ts`, `tests/hid.test.ts` |
| Request and reply matching, fragments, timeouts | `src/transport/session.ts` | `tests/session.test.ts` |
| Model capability matrix in code and on the landing page | `src/protocol/model.ts`, `index.html` | `tests/landing.test.ts` |
| Automatic case/holder detection from DUSN and mixed-kit capabilities | `src/protocol/dusn.ts`, `src/device/hardware.ts`, `src/protocol/model.ts`, `src/ui/panes.ts`, `src/ui/settings-pane.ts` | `tests/protocol.test.ts`, `tests/app.test.ts`, `tests/ui.test.ts`, `e2e/simulator.spec.ts` |
| What is deployed to GitHub Pages, and its relative base | `.github/workflows/pages.yml`, `vite.config.ts`, `public/.nojekyll` | `tests/deploy.test.ts`, `e2e/live.spec.ts` |
| Link-preview addresses | `index.html` | `tests/deploy.test.ts` |
| Pinned Node.js and pnpm | `.node-version`, `package.json` | `tests/deploy.test.ts` |
| The version on the page | `package.json`, read by `vite.config.ts` | `.github/workflows/release.yml`, `e2e/release.spec.ts` |

More on each: [Privacy and security](../README.md#privacy-and-security),
[Deploying](../README.md#deploying), [Releasing](../README.md#releasing).

## Verification

- [Verification](../README.md#verification): the commands, what the tests
  establish, and what they do not.
- [Agent harness](agent-harness.md): how the repository keeps agents on those
  rails, the kinds of evidence, and how the harness is changed.
- [Fonts](fonts.md): the faces made for each language, and how to rebuild them
  when a translation changes.

## Work

- [Backlog](../Backlog.md): open outcomes. Finished work is in the Git history.

## Rules for these documents

- `AGENTS.md` stays a short entry point; `CLAUDE.md` only imports it.
- One owner for each contract. Link to it; do not copy it.
- No task plans, session notes or review transcripts in the repository.
- `tests/harness.test.ts` fails on a broken link, a document the index does
  not reach, a command `package.json` does not have, or a path that is gone.
