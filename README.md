# Python is all you need?

[Explore the interactive results](https://scristobal.github.io/py-is-all-u-need/) · [Website source](site/index.html)

A small live comparison of tool interfaces for GPT-6.3 Astra (medium reasoning). This is a standalone experiment using Pi's `pi-ai` client, **not** a change to Pi or an exact replication of the Bash-only article.

## Results

36 live trials, two runs per task per interface. All passed. Values are per-run means except for total catalog cost.

| Interface | Input tokens | Output tokens | Model steps | Seconds | Total USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Four tools | 1,680 | 197 | 3.17 | 13.95 | 0.2556 |
| Bash only | 1,687 | 220 | 3.33 | 13.70 | 0.2675 |
| Python via uv | 1,369 | 227 | 3.33 | 13.14 | 0.2403 |

Python used less input but generated the most output. The cost difference largely disappeared when the rename task ran inside Git: replacing the original rename trials with the six passing follow-ups gave totals of $0.2412, $0.2420 and $0.2393 respectively. This is too small a study to claim a reliable speed or cost winner. The four-tool agent made 25 Bash calls, one edit, and no read or write calls. Both Bash-capable groups invoked Python in 7/12 trials each.

## Design

- **Baseline:** `bash`, `read`, `write`, and unique exact-match `edit`.
- **Bash:** `bash` only. It can launch Python.
- **Python:** `python` only. Code goes to `uv run --no-project --script -`. It can launch other programs.

The same model, instructions, task prompt, files, output limits and turn budget apply to all three. Tool schemas and descriptions differ. These are minimal tools, not Pi's built-in implementations. Each trial starts a fresh conversation and directory. Each call starts a separate process. Bubblewrap exposes `/usr` read-only, a disposable `/tmp`, and the writable task directory, without host home or network. The main fixtures aren't Git repositories. A separate follow-up repeats the rename task in a committed local Git repository. The model never sees the grading code. No dependencies are downloaded by the tools.

`tasks.mjs` generates six cases:

| Task | Check |
| --- | --- |
| config | Exact single value edit in JSON |
| crlf | Exactly two byte changes across 36 similar INI sections |
| rename | Exact rename across 13 modules; preserve comments and a legacy module |
| logs | Exact CSV from the final states of 353 jobs across 2,500 events |
| bug | Python interval merge tests for empty, nested, touching and unsorted inputs |
| feature | Node CLI and module tests for default, false and strict active filtering |

For exact checks, file contents and file sets must match. Behavioral checks also constrain file count. Tests are finite, not proofs of correctness. A tool error means a nonzero process exit or process failure, not all errors a program might catch or mask. Each model response counts as one step, including the final reply. Input includes cached reads; costs use the model catalog, not an invoice. Wall time includes model and tool calls, but not setup or hidden checks. Up to three main tasks run concurrently; a follow-up also overlapped some runs. Timing is noisy. Each task rotates the starting interface across two repetitions. The small sample and repeated fixtures limit generalization.

## Reproduce

Read the recorded results offline with `python summarize.py`. Each line in `results/*.jsonl` contains one trial, including tool arguments, returned text, final reply, usage and grade.

For a **new live run** (consumes account quota), use Linux with working unprivileged bubblewrap, Node, Python, Bash, uv, rg and Git under `/usr`, and Pi 1.12.0 authenticated to `openai-codex`. Set `PI_AI_DIR` to the absolute path of the installed `@earendil-works/pi-ai` directory if it differs from the default in `run.mjs`. The script uses that version's internal streaming API. Pi supplies the bearer token to the runner, not to the tool subprocesses.

```sh
out=$(mktemp -d)
export out
printf '%s\n' crlf logs rename bug config feature | xargs -P3 -I% sh -c 'node run.mjs 2 % >"$out/%.jsonl"'
python summarize.py "$out"
```

For one task and one repetition across all three interfaces use `node run.mjs 1 config`. Diagnostics and pilot runs are not part of the scored dataset. All six graders were also checked against the unchanged inputs and rejected them.

## Git follow-up

All six main rename trials attempted Git commands despite the lack of a repository. The Python runs used `subprocess.run` without checking the return code, so Pi-style process-level error counts alone would miss their failures. The summaries also count the Git diagnostic in returned text. `git-control/rename.jsonl` contains six new trials with a real repository (`GIT_FIXTURE=1 node run.mjs 2 rename`). Run `python summarize.py git-control` for those results alone. The main summary also shows what happens if you replace, rather than double-count, the original rename trials.
