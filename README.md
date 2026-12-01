# Peel

Photograph a poster, open it into editable layers, change its text, artwork or background, and apply your changes back to the same photo. Or describe a poster and get three layouts to work with.

The public landing page is static and can be deployed to Vercel. The complete editor and Python backend run locally with Docker. No GPU, account or API key is required for the default workflow.

## Run the full editor with Docker

Install and start [Docker Desktop](https://docs.docker.com/get-started/get-docker/) with Linux containers enabled. Linux users can also use Docker Engine with the Compose plugin. Then:

```sh
git clone https://github.com/Muhammad-AbdullahGhani/Peel.git
cd Peel
docker compose up --build -d
```

Open **http://localhost:8080/app.html**. Start with one of the built-in samples before trying your own photo. The landing page is also available locally at http://localhost:8080.

The first build requires internet access to download dependencies and OCR weights and can take several minutes. Subsequent starts reuse the image. Processing runs on the CPU; complex images take longer. The container includes the frontend, backend, OCR weights and bundled segmentation model.

```sh
docker compose logs -f peel   # Check startup and processing logs
docker compose down           # Stop the app
```

Export your work before stopping or restarting. Photo sessions are temporary; they are cleared on server startup. Only the four most recently opened sessions are kept. The default port binding is limited to your own computer.

If port 8080 is occupied, copy `.env.example` to `.env`, set `PEEL_PORT=8081`, rerun `docker compose up -d`, and visit http://localhost:8081/app.html.

### Optional Claude integration

The built-in reader handles design briefs without an API key. To enable the optional Claude reader for briefs and text edit requests, copy `.env.example` to `.env` and set:

```dotenv
ANTHROPIC_API_KEY=your-own-key
```

Run `docker compose up -d` again to apply the setting. This sends written requests and relevant text lines to Anthropic and may incur API charges on your account. Photo processing remains local. Never put an API key in the landing-page build or commit your `.env` file.

## Deploy only the landing page to Vercel

Import the Peel repository into Vercel and keep the repository root as the Root Directory. The committed `vercel.json` provides:

| Setting | Value |
| --- | --- |
| Framework | Vite |
| Install command | `npm ci --prefix web` |
| Build command | `npm run build:landing --prefix web` |
| Output directory | `web/.artifacts/landing` |

No environment variables or Python backend are needed on Vercel. If deploying from the parent `AIPortfolio` workspace instead of the standalone Peel repository, set the Root Directory to `poster-app`.

The landing build emits only the home page. It includes screenshots, the recorded walkthrough, a peelable poster, a layer preview, a before-and-after slider, browser-generated PNG previews, Docker instructions, troubleshooting and known limitations. It makes no backend API calls. Editor buttons point to setup instructions; the editor itself is not published. An old `/app.html` link redirects to setup.

Preview the same static output locally:

```sh
npm ci --prefix web
npm run build:landing --prefix web
npm run preview:landing --prefix web
```

The preview command prints the local URL. The normal `npm run build --prefix web` separately builds the complete local app into `web/dist`, so preparing the Vercel page does not replace the editor build.

## Run without Docker on Windows

With Node.js and Python 3.12 or later installed:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r server\requirements.txt
npm.cmd ci --prefix web
npm.cmd run build --prefix web
.\run.ps1
```

`run-desktop.ps1` opens a separate window. `run-phone.ps1` exposes the editor to a phone on the same network using a temporary access key. The Docker setup intentionally listens only on localhost.

## Project layout

- `server/`: vision, segmentation, typography analysis, design advice and the optional Claude reader.
- `server/models/`: bundled U2-Net small segmentation weights.
- `web/index.html`, `web/src/landing/`: the product landing page and browser previews.
- `web/app.html`, `web/src/`: the full editor.
- `web/src/design/`: brief reading, layouts and rendering shared by the previews and editor.
- `demo/peel-demo.mp4`: recorded walkthrough, included in both builds automatically.
- `Dockerfile`, `compose.yaml`: the local application.
- `vercel.json`: static landing-page deployment settings.
- `tools/`: rendering tools, browser checks and demo recording.

## Checks

Run `npm run build:landing --prefix web` for the static build and `node tools/landing_static.mjs` for browser checks against its preview (start `npm run preview:landing --prefix web` first). This verifies there are no API requests, setup links work, PNG downloads work, and desktop and mobile layouts fit.

For the full editor, start the local server on port 8080 and run `npm run check --prefix web`. `npm run check:phone --prefix web` additionally checks emulated phone layouts. Phone browser emulation does not replace testing on a physical device.

## Known limits

- Frame detection was correct on 3 of 8 unseen photos in the current test set. Correct the corners manually when necessary.
- Separating lettering from detailed artwork takes around 15 seconds and can miss letters that match the picture behind them.
- Font matching chooses the closest bundled font rather than identifying an exact commercial typeface.
- Design advice uses measured rules, not Claude.
- The Claude path and a physical phone have not been tested.
- Container startup still needs verification on a machine with a running Docker engine.

The [Docker Compose quickstart](https://docs.docker.com/compose/gettingstarted/) describes local containers; the [Vercel Vite guide](https://vercel.com/docs/frameworks/frontend/vite) covers the static deployment.
