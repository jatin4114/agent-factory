Build a team called "Content Engine" that turns one recorded video into a week of short-form content, and keeps each run cheap.

INPUT
- Starts when a new video lands in the workspace inbox (watch trigger), or manually with a file path.
- Videos are my own talking-head recordings: long videos, reels, or raw clips.

PIPELINE
1. Transcriber: run `transcribe` on the video (local, free). Keep the .srt and the timestamped lines.
2. Key-point extractor (Haiku): read the transcript once and write one `brief.md` in outputs/<video-name>/ with:
   - a one-line topic
   - 5 to 8 key points, each with a quote and its [start-end] timestamps
   - 3 to 5 clip candidates of 20 to 60 s that start and end on sentence boundaries, each with a hook line
   Every later agent works from brief.md, not the full transcript, so the long text is only read once.
3. Clipper (Haiku): for each clip candidate, `video_make_short` (1080x1920, blur layout, shorts captions, normalize on)
   to outputs/<video-name>/clips/clip-N.mp4, then `video_thumbnail` for each. No custom grading or effects here.
4. Writer (Sonnet): from brief.md, write in one pass:
   - X: one thread of 5 to 7 tweets plus 2 single tweets
   - LinkedIn: one post of 150 to 250 words, plain text, hook in the first line
   - Instagram: a caption with hashtags for each clip, and the text for one 6 to 8 slide carousel
   - Reel and Shorts titles and descriptions for each clip
   - Notes: notes.md, a clean study-note summary of the video with the key points as headings
5. Slide maker (Haiku): turn the carousel text into slides.html (one 1080x1350 slide per section, big type, my brand
   colours if a brand sheet is in the workspace) and slides.md. No image generation, as it costs money.
6. Approval: show me everything in one approval step: clips, thumbnails, posts and slides.
7. Publisher (Haiku): after I approve, put each draft in the Outbox with `save_to_outbox`
   (x, linkedin, instagram, youtube, tiktok), attaching the matching clip or thumbnail. Never post directly.

COST RULES
- Run budget: $0.50 per run.
- Haiku for every step except the Writer. Sonnet only for the Writer. Never Opus.
- Each agent gets at most 6 steps. No web search, no image generation, no paid tools unless I ask.
- Agents pass file paths and brief.md, not full transcripts.

OUTPUT
All files go in outputs/<video-name>/ (clips/, brief.md, notes.md, slides.html, posts.md). The final output is a
short checklist of what is in the Outbox and where each file is.

LATER (not now)
When the for-each step exists, the Clipper and Instagram captions should run once per clip in parallel. For now one
agent loops over the clips itself. Heavier edits (the reel-edit and effects skills: kinetic type, grade, effects) stay
a separate manual step, done on a clip I pick from the Outbox.
