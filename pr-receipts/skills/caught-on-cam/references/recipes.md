# Recipes

Adapt the names to the project; check its README or CLAUDE.md for the real commands.

## Django

Give each version its own database, because migrations that exist only on the branch would break the base version. `QA_SIDE` is `before` or `after`. This works if settings read `DATABASE_URL`; otherwise use whatever variable they read.

SQLite (simplest, if the project uses no Postgres-only features):

```bash
QA proof .qa-proof/x.mjs --base main \
  --prepare 'export DATABASE_URL=sqlite:////tmp/qa_$QA_SIDE.db; rm -f /tmp/qa_$QA_SIDE.db; python manage.py migrate -v0 && python manage.py loaddata qa_seed -v0' \
  --serve 'DATABASE_URL=sqlite:////tmp/qa_$QA_SIDE.db python manage.py runserver --noreload {port}'
```

Postgres: the same, with `DATABASE_URL=postgres://localhost/qa_$QA_SIDE` and `dropdb --if-exists qa_$QA_SIDE && createdb qa_$QA_SIDE &&` in place of `rm`.

- A variable already in the environment normally wins over `.env`. Confirm that for the project, since `.env` is linked into the base checkout and may name a real database.
- Use the project's Python: `.venv/bin/python` and `uv run` both work, as `.venv` is linked too.
- Tailwind output that git ignores is missing from the base checkout: build it in `--prepare`.
- allauth sign-in in `setup`: `page.goto('/accounts/login/')`, fill, submit, then wait for the next page with `page.waitForURL`. Use a seeded test user with a verified email.

## Astro

```bash
QA proof .qa-proof/x.mjs --base main --serve 'npx astro dev --port {port}'
```

- `node_modules` is linked from the current folder. If dependencies changed on the branch, pass `--link .env --prepare 'npm ci'`.
- Scroll animations (AOS) hide content until it is scrolled to: call `scrollIntoViewIfNeeded()` in a `step`.

## Phone layout

`--size 390x844` on any command.
