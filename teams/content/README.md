# Content Team

One video in, everything you tick out. Runs in Agent Factory; started from the app or from Claude Code
with `/content`. Design notes: `G:\Video\projects\2026-12-reel-automation\TEAM-PLAN.md`.

## The steps

| # | Step | File | Model | Runs for |
|---|---|---|---|---|
| 1 | Prepare (no AI): job folder, video facts, transcript | tool `content_prepare` | none | always |
| 2 | Planner: `brief.md` and suggested outputs | `agents/planner.md` | Sonnet | always |
| 3 | Choose outputs: you tick | | you | always |
| 4 | Video Editor: quick edit | `agents/video-editor.md` | Haiku | main-video |
| 5 | Clipper: shorts from a long video | `agents/clipper.md` | Haiku | clips |
| 6 | Thumbnail Maker | `agents/thumbnail-maker.md` | Haiku | thumbnail |
| 7 | Video Copywriter | `agents/video-copywriter.md` | Haiku | video-copy |
| 8 | Social Writer | `agents/social-writer.md` | Sonnet | linkedin-post, x-thread, threads-post, engagement-post |
| 9 | Long-form Writer | `agents/longform-writer.md` | Sonnet | linkedin-article, blog |
| 10 | Slide Maker | `agents/slide-maker.md` | Haiku | carousel |
| 11 | Reviewer | `agents/reviewer.md` | Haiku | always |
| 12 | Final review: you approve | | you | always |
| 13 | Packager: Outbox drafts, `ready-to-post.md` | `agents/packager.md` | Haiku | always |

Steps 4 to 10 run side by side. Unticked ones are skipped and cost nothing.

## Modes
- **Pilot**: you review every step. Approve (edits flow on), or write what to change and **Send back**.
- **Ready**: you review once, at Final review. With a preset, the tick-list is skipped too.

Switch at the top of the team's page in the app.

## Change things
- **What an agent does**: edit its file in `agents/` (or click the agent on the canvas; the file opens
  there). Top lines are settings; `## Instructions` is what it is told; `## Task` is its message each run.
- **Model**: `model: haiku | sonnet | opus`.
- **Skills**: add names to `skills:`; set `shell: yes` if the skill runs scripts.
- **Outputs, presets, order of steps**: edit `team.json`, then `npm run team:content`.

## Your own edit
Edited a reel yourself (in Claude Code)? Start with `edit: <final video>` in the input, or
`/content start --edit <final video>`. The team posts that file unchanged, drops "Edited main video" from
the tick-list, keeps the job in `<that project>\content\`, and gives the Planner your storyboard and notes.

Each job's files: `G:\Video\projects\YYYY-MM-name\` (`brief.md`, `edit\`, `clips\`, `thumbs\`,
`copy\`, `carousel\`, `review.md`, `ready-to-post.md`).
