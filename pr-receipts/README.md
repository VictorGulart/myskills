# pr-receipts

**Show the bug. Show the fix. Attach both to the PR.**

A [Claude Code](https://code.claude.com/docs) skill that tests a web feature in a real browser and, when you ask, records separate before and after videos for your pull request.

![Before and after a bug fix, side by side](docs/demo.gif)

## What it does

- **Tests a feature.** Claude writes a short scenario, and a script runs it with Playwright and reports only a pass or the reason it failed.
- **Records `before.mp4` and `after.mp4`.** The old version runs from a temporary git worktree, so your branch is never touched. Add `--compare` for a side-by-side video too.
- **Rejects bad evidence.** If the "before" video doesn't show the bug, or the "after" doesn't pass, it prints `NOT PROVEN` and why.
- **Uses little context.** Page dumps, logs and videos stay on disk. Claude reads a few lines and one small image.

## Install

```bash
git clone https://github.com/VictorGulart/pr-receipts
mkdir -p ~/.claude/skills
cp -r pr-receipts/skills/caught-on-cam ~/.claude/skills/
node ~/.claude/skills/caught-on-cam/scripts/qa.mjs setup
```

Restart Claude Code afterwards. You need Node 20 or later and git, plus:

- `ffmpeg` for MP4 and side-by-side videos (without it you get WebM)
- `gh` 2.99 or later to attach videos to a PR

## Use

Ask Claude Code:

> Use caught-on-cam to test this fix and make before and after videos for the PR.

Or run it yourself:

```bash
QA=~/.claude/skills/caught-on-cam/scripts/qa.mjs
node $QA test  .qa-proof/rename.mjs --url http://localhost:8000
node $QA proof .qa-proof/rename.mjs --base main --serve "npm run dev -- --port {port}"
```

A scenario has steps, which must work on both versions, and checks, which fail before the fix and pass after it. Their names become the video's captions, shown just before each action:

```js
export default async ({ page, step, check, expect }) => {
  await step('Open the student', () => page.goto('/students/1/'))
  await step('Change her name to Ana Souza', () => page.getByLabel('Name').fill('Ana Souza'))
  await step('Save', () => page.getByRole('button', { name: 'Save' }).click())
  await check('The new name is kept', () =>
    expect(page.getByLabel('Name')).toHaveValue('Ana Souza'))
}
```

Run `node $QA help` for every option. [recipes.md](skills/caught-on-cam/references/recipes.md) has commands for Django and Astro.

## Before you record

- The old version reuses your `.env`. If you use `--prepare` to migrate or seed, make sure it points to a local throwaway database.
- Use test accounts and made-up data, because the videos show whatever is on the page.
