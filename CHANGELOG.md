# Changelog

## v1.0.0 — 2026-12-29

- First release: read the values out of your env files, search the build output for them, and fail CI when one is there.
- Values are masked in the report, so the tool never prints a secret to a log.
- Also flags an env file that itself ended up inside the build folder.
- `--json` for scripts, `--min-length`, `--max-file-mb`, `--dir`, `--env`.
