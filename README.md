# myskills

My Claude Code skills and plugins, grouped by category in [`skills.txt`](skills.txt).

```sh
./install.sh list            # show everything, by category
./install.sh all             # install everything
./install.sh testing         # install one category
./install.sh codixel stripe  # install specific skills
```

Add a skill: add a line to `skills.txt` under its `[category]`.
Needs `claude`, `npx`, `git`, and `uv` (for graphify).
`vendor/` holds skills with no upstream source.
