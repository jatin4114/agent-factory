Rebuild the Slide Maker in the "Content Engine" team so it makes carousels I can post as they are.

WHAT IS WRONG NOW
- The slides copy the Hinglish carousel text. Slides must be in English only, even when the video is in Hindi or
  Hinglish. Captions and reels can stay Hinglish; slides cannot.
- Every slide is the same: a headline and a line of text on a flat background. Nobody stops scrolling for that.
- slides.html is a web page, not something I can upload. Instagram and LinkedIn need one image per slide.

WHAT I WANT
Each carousel is 6 to 8 portrait slides (1080x1350 PNG) that look designed, not typed:
- Information: every slide carries one concrete idea, a number, a date, a step, a comparison or a quote from the
  video. No filler slides and no vague lines like "Bitcoin is interesting".
- Graphics: each slide has a visual that explains the idea: an icon or icon group, a flow diagram, a timeline,
  a bar chart, a big stat, a before/after or this-vs-that split, a numbered checklist, or a pull quote.
  No two slides in a row use the same layout.
- Text: a short headline with one highlighted keyword (my signature Instrument Serif italic in amber), supporting
  text of 25 words or fewer, never a paragraph.
- Look: my "Midnight Glass" brand: Ink #07080F and Deep Navy #0B1230 background, Electric Blue #2F6BFF and
  Violet #8B5CF6 glow, Signal Cyan #3EC6FF for numbers, Ember Amber #FFB547 for the one keyword, Glass White text,
  glass cards with soft glow, a faint grid. Inter for text, Instrument Serif italic for the keyword, a mono font
  for labels and numbers.
- Carousel structure: slide 1 is a cover hook that makes people swipe (a question or a bold claim, plus a
  "swipe" cue). The middle slides teach, one idea each, in the order of the video. The last slide is a CTA
  with one ask (save, follow or comment a keyword) and my handle.
- Every slide shows the slide number and a progress bar, and the middle slides keep the same background flow so
  the carousel feels like one piece when swiped.

HOW
- No image generation and no paid tools. Graphics come from code: an icon library, SVG charts and CSS.
- The Slide Maker (Haiku) does not write HTML. It reads brief.md for facts and numbers, plans the slides, and
  calls a `make_carousel` tool with a short JSON plan: a layout for each slide plus its text, icons and data.
- `make_carousel` renders the slides with a fixed, tested design system, shrinks text that would overflow, and
  saves into outputs/<video-name>/carousel/:
  - slide-01.png ... slide-NN.png, ready to post
  - slides.html, a preview of all slides
  - slides.md, the slide text for copying
  - slides.json, the plan, so a slide can be fixed and the carousel re-rendered without rerunning the team
- Layouts: cover, stat, points, flow, timeline, compare, chart, quote, statement, cta.
- The Writer writes the carousel text in English too, so the Outbox caption matches the slides.
- The Publisher attaches all slide PNGs, in order, to the Instagram carousel draft and to a LinkedIn
  document-post draft.
