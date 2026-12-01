# Peel

Photograph a poster, find it, open it into 3D layers, change the text, artwork or background, and print it back into the same photo. Or describe a poster and get three designs to edit.

## Run

    .un.ps1            in a browser, http://127.0.0.1:8080
    .un-desktop.ps1    in its own window
    .un-phone.ps1      from a phone on the same network

Everything runs locally on the CPU. Claude reads design briefs and edit requests only when `ANTHROPIC_API_KEY` is set; otherwise an offline reader does.

## Where things are

- `server/` vision (`vision.py`, `texture.py` for lettering over pictures), segmentation, advice, optional Claude reader
- `web/app.html`, `web/src/` the editor; `web/index.html`, `web/src/landing/` the landing page; `web/src/design/` layouts and brief reader
- `tools/render_art.mjs` renders the artwork and walls; `make_samples.mjs`, `make_media.mjs` rebuild samples and page pictures (server on 8080, then `npx vite build` in `web`)
- Checks: `features.mjs` (the ten features), `editor_shots.mjs`, `landing_shots.mjs`

## Known limits

- The live camera box was right on 3 of 8 unseen photos; most wrong boxes are hidden, not corrected.
- Separating lettering from detailed artwork takes about 15 s and can miss letters that match the picture behind them.
- Font matching picks the nearest of the built-in fonts. Advice is measured by rules, not by Claude.
- The Claude path and a physical phone have not been tested.
