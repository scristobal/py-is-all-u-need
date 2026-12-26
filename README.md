# Is Python all you need?

[Read the study](https://scristobal.github.io/py-is-all-u-need/) · [45 trial records](results/trials.jsonl) · [Reproduce the benchmark](#reproduce)

Can a coding agent replace a shell and three file tools with one Python+uv interface? GPT-6.3 Astra at `xhigh` tackled five real bugs, three times per setup.

| Setup | Verified fixes | Mean cost | Mean time | Cost per verified fix |
|---|---:|---:|---:|---:|
| Python+uv | 15/15 | $3.89 | 327.5s | $3.89 |
| Bash only | 15/15 | $4.53 | 348.8s | $4.53 |
| Four tools | 13/15 | $4.72 | 337.7s | $5.45 |

Python+uv cost 17.7% less per attempt than four tools and 14.1% less than Bash only. The mean time difference against four tools was 3.0%. The setups ran in separate batches, so service latency and cache conditions could affect the comparison. Five public projects from one ecosystem cannot establish equal reliability or a general speed advantage.

## Method

Every attempt started with a fresh conversation and a clean Git repository containing one initial commit. Nix pinned the tools, project snapshots and test dependencies. Bubblewrap isolated the workspace from the network and host home directory. The agent got a bug description, not the upstream patch or new upstream tests. The prompts describe known behavior; prior model exposure to the public repositories is unknown.

- **Four tools:** Bash, read, write and exact-match edit.
- **Bash only:** a single shell interface.
- **Python+uv:** one `python(code: str)` function, described as “Run Python+uv, including reading, creating and editing files and running subprocesses.”

Python+uv runs `uv run --project /agent python -` from `/work`. The private project starts with an empty dependency list. Its virtual environment, lockfile, cache and helpers persist between calls, but not between trials. Variables reset on each call. [Pinned offline wheels](nix/wheels.nix) are available. The private environment is removed before grading. Both scripting interfaces can launch other programs.

| Project and upstream fix | Behavior under test | Failing checks before the fix |
|---|---|---:|
| [sqlparse](https://github.com/andialbrecht/sqlparse/commit/8f978caa7cc777d845d358bfc82ea30110395d32) | Split nested SQL statements, loops and inline CASE expressions | 3 |
| [Click](https://github.com/pallets/click/commit/7d05a59b9d46a415d85937630d1d812cf477f60a) | Preserve option source during conversion, callbacks and flag arbitration | 3 |
| [Jinja](https://github.com/pallets/jinja/commit/66587ce989e5a478e0bb165371fa2b9d42b7040f) | Read an incoming value before reassignment across branches | 1 |
| [Packaging](https://github.com/pypa/packaging/commit/cd91074b050056e2013c08611370abb4138165e7) | Retain exact prerelease opt-ins under range operations | 3 |
| [Markdown](https://github.com/Python-Markdown/markdown/commit/479b67ede449136aaf90ee990be0138a727b7220) | Pair ambiguous emphasis runs and preserve nested text | 4 |

[Source revisions and hashes](nix/projects.nix) · [Prompts and grader](field.mjs)

A verified fix must pass the restored upstream suite in a fresh sandbox, preserve the original tests and supply a new `tests/test_reproduction.py` that fails on the original package and passes with the candidate. Only the submitted package enters the upstream suite. Standard project exclusions and platform skips remain in place. Click excludes stress tests and filters a pytest deprecation warning. Packaging excludes opt-in property tests. The Markdown prompt explains two corrected expectations.

Each attempt allowed up to 24 model responses, 8,192 output tokens per response and 180 seconds per tool invocation. The runner used up to three workers. Python+uv was measured separately from the matched Bash only and four-tool controls. Elapsed time includes inference, private project creation and tool calls, but not checkout preparation, quota pauses or independent grading. Costs are catalog estimates, not subscription charges. Means include failures. Cost per verified fix divides total expenditure by successful fixes.

## Reproduce

### Rebuild the homepage without inference

Use Node.js 24 from the repository root. The [published records](results/trials.jsonl) include grades, timings, token counts, costs and environment identifiers. They exclude raw conversations, patches, sandbox logs and account data.

```sh
node --test *.test.mjs
node study.mjs
python3 -m http.server 8766 --bind 127.0.0.1 --directory site
```

Only `site/index.html` and `site/.nojekyll` are deployed to GitHub Pages.

### Run the evaluation

Use x86-64 Linux, Nix with flakes and user namespaces enabled, Pi 1.12.0 and an authenticated `openai-codex` account. Set `PI_AI_DIR` to the installed `@earendil-works/pi-ai` directory if it differs from the default in `run.mjs`. Model calls consume account allowance. Test code runs offline; the host needs network access to acquire dependencies and request inference.

```sh
nix run path:./nix#field -- --check  # sandbox and grading controls, no inference
nix run path:./nix#field -- --plan   # pending attempts
nix run path:./nix#field             # live; same command resumes
```

The runner stores private checkpoints under `runs/field-astra-xhigh/` and refreshes `dashboard/field/` after each grade. The shared quota gate pauses on rate limits. `runs/` and `dashboard/` are local and ignored by Git. Published measurements never count as completed local trials. After a complete run, `node export-results.mjs` replaces the published metrics with a filtered export. Review the changes before sharing.

## Public domain

Created by Samuel Cristobal. The original work in this repository is dedicated to the public domain under [CC0 1.0 Universal](LICENSE). Third-party projects and dependencies retain their own licenses.

Inspired by [Bash-only](https://ytimesy.com/blog/bash-only).
