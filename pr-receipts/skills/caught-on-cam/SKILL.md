---
name: caught-on-cam
description: Test a web feature or bug fix in a real browser with Playwright while using very little context, and optionally record before/after videos to attach to a pull request. Use whenever the user asks to QA, check or verify a UI change, confirm that a fix works, reproduce a UI bug, show before and after, record a demo or evidence of a change, or add a video to a PR, even if they don't mention Playwright. Not for unit tests or for building a permanent e2e suite.
---

# Caught on cam

Write one short scenario, then let `scripts/qa.mjs` run it. The script keeps page dumps, logs and video out of the conversation and prints only a few lines. Run it; there is no need to read its source (`qa.mjs help` lists the options).

`QA` below means `node <this skill's folder>/scripts/qa.mjs`. Run it from the project's folder. If it says Playwright is missing, run `QA setup` once.

## 1. Scenario

Learn selectors from the templates or components in the diff first, since that is already in context. If they are unclear, `QA look <url>` lists the page's controls.

Save as `.qa-proof/<name>.mjs` (the folder ignores itself in git):

```js
// Optional, off camera: sign in with a test account
export const setup = async ({ page }) => { /* ... */ }

export default async ({ page, step, check, expect }) => {
  await step('Open the student', () => page.goto('/students/1/'))
  await step('Change her name to Ana Souza', () => page.getByLabel('Name').fill('Ana Souza'))
  await step('Save', () => page.getByRole('button', { name: 'Save' }).click())
  await check('The new name is kept', () => expect(page.getByLabel('Name')).toHaveValue('Ana Souza'))
}
```

- `step` is how to get there and has to work on both versions. `check` is the claim, so it fails before the fix and passes after. The script uses this difference to reject a "before" video that merely crashed.
- Names appear as captions in the video, shown for a moment before the action starts. Write them for the reviewer, in the language of the PR, as what is about to happen ("Save without a lesson total"). Keep one visible action per `step`, since a caption covering several is out of date by the second one.
- Cover the changed behaviour plus one nearby case that could have broken, not the whole page.
- Use role, label or text locators. `expect` already waits, so add no sleeps.

## 2. Test (default)

`QA test .qa-proof/<name>.mjs --url http://localhost:8000`

Reply with the result in a line or two. On a failure, the error line is usually enough; open the screenshot only if it isn't. A failed `check` is a finding: fix the app or report it, and don't loosen the check to get a pass.

## 3. Before/after video (only if asked)

First get `test` passing on the current code, because recording is slower. Then:

`QA proof .qa-proof/<name>.mjs --serve "<dev server command using {port}>" --base main`

It checks out the base commit in a temporary worktree, records it, then records the current folder (uncommitted changes included), and cleans up. The user's branch is never touched.

- `--prepare "<cmd>"` runs in each version before its server: migrations, seed data, builds. Use it whenever the scenario changes data, so both runs start equal.
- Before using `--prepare`, find out which database the project's settings point to. Migrating or seeding has to hit a local throwaway one; if it might be shared or production, stop and ask.
- Fix already committed on the base branch: `--base <commit before it>`.
- Both versions already running: `--before <url> --after <url>` in place of `--serve`.
- New feature with no "before": `--after-only`.
- Side-by-side video as well, only if the user wants one: `--compare` adds `compare.mp4`.

Commands for Django and Astro are in [references/recipes.md](references/recipes.md).

The result is two separate videos, `before.mp4` and `after.mp4`, plus `pr.md` (`.webm` if ffmpeg lacks an H.264 encoder). Open `check.png`, one small image with both final frames, to confirm that the bug and the fix are really visible. Don't open the videos frame by frame. If it prints `NOT PROVEN`, act on the reason given and don't present the videos as evidence.

## 4. Add to the PR (only if asked)

Posting is visible to others, so do it when the user asked for it, and check that the videos show no real customer data.

`gh pr comment <number> --body-file <out>/pr.md --attach <out>/before.mp4 --attach <out>/after.mp4`

`--attach` needs gh 2.99 or later and push access. With an older gh, offer to update it, or give the user the file paths to drag into the PR. Never commit the videos.
