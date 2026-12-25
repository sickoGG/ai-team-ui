---
name: ai-team
model: opus
description: Run the local AI team - Claude Sonnet plans, Claude Opus leads and writes code, Hermes (GPT via Helix) and Antigravity (Gemini) review in parallel. Use when the user says /ai-team, "ให้ทีมทำ", "ให้ทีมช่วย", "ถามทั้งทีม", or wants Hermes and Antigravity on the same task.
---

Claude (this session) is the lead and the only one who edits files. Hermes and Antigravity are read-only advisers, called with the `ai-team` script. The only subagent is `planner` (Sonnet), for the plan step below; the user asked for it. This session is meant to run on Opus 5.6: if it is on another model, say so in one line and continue.

## Call the team

Bash tool, timeout 600000. Use a new OUTDIR under the scratchpad for each round:

- Both: `ai-team -o <outdir> --in <project dir> "<prompt>"`
- Long prompt, or one with quotes/code: Write it to a file, then `-f <file>` instead of the text
- One member: `--only hermes` or `--only agy`
- Let them discuss: `--talk <1-3>` (2 is a good default). After both answered, they reply to each other until both agree. Not with `--only`.
- Specialists: `--roles <list>`, see below. Not with `--talk` or `--only`.
- Timeout per member: `-t <sec>` (default 600)

Answers land in `<outdir>/hermes.md` and `<outdir>/agy.md`. Each call is a fresh conversation, so put all needed context in the prompt and ask for a short answer (e.g. max 20 lines).

## Specialists

`--roles` runs the listed ones in parallel, each with its own model and instructions, and writes `<outdir>/<role>.md`. The models below are the defaults; `ai-team --models` shows the current ones, and the user changes them in `~/.config/ai-team/models.conf`:

| Role | Model | Use for |
|---|---|---|
| `scout` | DeepSeek (Helix) | Finding the files, helpers and tests that matter, before planning in a project you do not know yet |
| `bugs` | GPT luna, high reasoning (Helix) | Logic errors, edge cases, error handling |
| `tests` | DeepSeek (Helix) | Behaviour the tests do not cover |
| `design` | Antigravity (Gemini) | Security, contracts, needless complexity |

- The Helix roles have file tools only, no terminal. Those tools can still write, so check `git status` after a round.
- `ai-team: ... failed, using ...` in the output means the role ran on the fallback model, because its own model failed or did not answer in 60% of the time limit. Mention it in the final answer.
- A scout can be wrong about line numbers and connections. Give its answer to the planner as a starting point, not as fact.

## Cross-check

After a review you may ask a second member about findings you cannot settle yourself. You choose the findings and who checks them; the members never talk freely. Write one line per finding, `<finder>><checker>: file:line - problem`, with `bugs`, `tests` or `design` on both sides, then run:

```bash
ai-team --cross <round>/points.txt -o <round>/cross --in <round>/review "<goal of the change>"
```

- First read the code. Settle what is clear, merge duplicates, and send only the rest. No doubtful findings: skip this step.
- Large changes: also send every finding that could lose data, open a security hole or break a contract, even if it looks clear.
- Choose a checker on another model than the finder, best `design` for `bugs` and `tests`, and `bugs` for `design`.
- The checker confirms or rejects with evidence, and the finder answers a rejection once. `CONFIRMED` and `DROPPED` are still opinions: look at the evidence before acting on it. Lines under `NEEDS CLAUDE` are yours to decide, with a reason. Details are in `cross.md`.
- One cross-check per review round. Never send a finding back a second time.

## When they discuss

Use `--talk 2` for questions and decisions, or when the user asks them to talk to each other. Reviews stay separate, so each member looks with fresh eyes. The whole conversation is in `<outdir>/talk.md`. The last `AGREED` or `NEEDS CLAUDE` line of the output says how it ended:

- `AGREED`: read `talk.md` and check the shared answer yourself before passing it on. Two models can agree on something wrong.
- `NEEDS CLAUDE: <reason>`: it is yours now. On a disagreement, check the open point yourself and decide, giving the reason. On a failure, read the error, fix what you can (e.g. a too long prompt) and rerun once. If it fails again, tell the user and continue with the answers you have.

## Pick the flow

- **Question / decision**: ask both with `--talk 2`, read `talk.md`, then answer with: where they agree, where they differ, and your recommendation.
- **Build / fix**: pick the size first, then run only its steps.

  | Size | What it is | Steps |
  |---|---|---|
  | Small | One file, a few lines, no risky area | 3 |
  | Medium | Anything between small and large | 1, 3, 4, 5 |
  | Large | 6+ files, or any change to a DB schema, API contract, auth or payments | 1, 2, 3, 4, 5 |

  1. Plan: in a large project you do not know yet, run `--roles scout` first and pass its answer on. Then Agent tool with `subagent_type: planner` and no `model` override (its definition sets Sonnet). Give it the request, the project's full path and any constraints already known. Wait for its plan; do not read the code or plan in parallel. If the project is not Python, tell it so and name the test command.
  2. Plan check: ask Hermes only (`--only hermes`) what in the plan is wrong, missing or bigger than needed. Fix the plan before coding.
  3. Code: you implement the plan and run the tests. Read only the files it names. If the plan is wrong, fix that part yourself and say what changed. Outside a git repo, copy each file to `<round>/before/` before editing it.
  4. Review: see "Review round".
  5. Check each finding against the code yourself, and use "Cross-check" for the doubtful ones. Fix the real ones, drop the rest, rerun the tests. At most 2 review rounds; run the second only if the first led to fixes.
- **Review only**: steps 4-5, one round, and report instead of fixing unless asked to fix.

## Review round

1. Make `<round>/review/` with `change.diff` (`git diff HEAD` plus new untracked files; outside git, `diff -u` against `<round>/before/`) and copies of the changed files and the few files needed to understand them. Leave out secrets.
2. Write one prompt file for all reviewers: the goal of the change, the `change.diff` path, and "take line numbers from the copied file, not from the diff". The script adds each role's own instructions and answer format.
3. Run them in one call. Add `tests` for large changes, or when the change adds behaviour without tests:

   ```bash
   ai-team --roles bugs,design,tests -o <round>/out --in <round>/review -f <round>/prompt.txt
   ```
4. Round 2 prompts also list every round 1 finding as fixed or rejected (with the reason), and ask only for fixes that do not work and new problems.

## Rules

- Prompts and the files they read go to outside models (Helix gateway, Google). Never include `.env`, keys or tokens, and never point the team at a directory of secrets.
- Antigravity runs headless: terminal commands are auto-denied. Give it files to read, not commands to run. Never add `--dangerously-skip-permissions`.
- Hermes can run commands; only the prompt tells it to stay read-only. After a round in a git repo, check `git status` for changes you did not make.
- If a member fails, say so with its error and continue with the other. Never invent its answer.
- Finish with: what was done, test result, which member found what, and what a cross-check changed.
- After any plan check or review round, end the final answer with the findings block below. The AI Team dashboard reads it.

## Findings block

One fenced block named `ai-team-findings`, one JSON object per line, every member finding from all rounds listed once:

````
```ai-team-findings
{"member":"hermes","location":"server.py:120","problem":"short description","verdict":"fixed","reason":""}
```
````

- `member`: `hermes`, `agy` or `hermes+agy`. The Helix roles `scout`, `bugs` and `tests` count as `hermes`, `design` as `agy`.
- `verdict`: `fixed`, `rejected` (`reason` required), or `open` when only reporting or not fixed yet.
- No findings: an empty block. A member that failed gets no line. No secrets in any value.
