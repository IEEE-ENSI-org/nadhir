# Booth demo (without the physical prototype)

Three pieces, all on one laptop:

| Piece | What the jury sees | URL |
|---|---|---|
| **Dashboard**, logged in as the booth account | The real dashboard: live values, alerts, alert timelines, monthly report with two weeks of history | http://localhost:8080 |
| **Test bench** as a *virtual box* | Three gauges and three lamps on screen. It sends readings to the dashboard exactly like the Raspberry Pi would, using the same rules | http://localhost:8080/bench.html |
| **3D prototype preview** | The monitoring box in 3D: labelled parts, status lights, and an "installed" view in front of a substation panel | http://localhost:8000/prototype.html |

## 1. Once, before the event

```bash
cd dashboard/frontend && npm install && npm run build          # the API then serves the dashboard and bench on :8080
cd ../backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
NADHIR_PASSWORD='choose-a-password' .venv/bin/python booth.py setup --url http://localhost:8080
```

`booth.py setup` creates a separate customer, **NADHIR Live Demo** (site `booth-demo`), so real customers and the shared *Demo* site are never touched. It sets up:

- the login `demo` (use `--user` to change it, and `--language fr` for French)
- setup marked as done, standard thresholds, and short delays so things happen while visitors watch (offline after 15 s, escalation after 60 s)
- four contacts with fake numbers: guard, electrician, maintenance manager, plant manager
- a box token for the bench, kept in `backend/.booth_token` (git-ignored)
- two weeks of history with five past alerts, their replies and recorded outcomes, so the charts, the alert log and the monthly report are not empty

It prints a link like `http://localhost:8080/bench.html#box=…`. Open it once in the booth browser and the bench remembers the token.

## 2. At the booth

```bash
cd dashboard/backend && .venv/bin/python api.py                # terminal 1: dashboard + bench on :8080
cd website && python3 -m http.server 8000 --bind 127.0.0.1     # terminal 2: 3D preview on :8000
```

- **Screen 1:** the bench. Press **▶ Guided demo** for a 3-minute story with captions: normal → oil drifts (WATCH) → limit + red lamp + siren (INTERVENE NOW) → guard and electrician reply → covered gauge ("check needed") → box unplugged (SYSTEM OFFLINE) → back to normal. Press **H** to hide the controls.
- **Screen 2:** the dashboard, logged in as `demo`. It follows the bench within 2–5 s.
- **Screen 3 / tablet:** `prototype.html?tour` loops the 3D tour on its own (attract mode). Visitors can drag it, and auto-rotate comes back after 25 s.

You can also drive the bench by hand: scenario buttons, sliders, lamps, the siren, **Unplug box**, and the reply buttons (Guard 1/2, Electrician Coming/Watch/False alarm) for the latest alert.

**Real Telegram alerts (optional):** set up the bot (`api.py telegram-setup`, see `ALERTS.md`) and link your phone to one of the booth contacts in Settings. Then tick *Real Telegram alerts* on the bench. Alerts go to that phone and the jury can reply from it. Unticked, recipients and replies are recorded by the bench, so no message leaves the laptop.

**Between visitors:** `.venv/bin/python booth.py reset` clears today's live data and keeps the history. `reset --history` rebuilds the history too.

## Notes

- The dashboard header shows a *Simulator* label. For a dev server, `VITE_DATA_SOURCE="Live demo" npm run dev` changes it. For the built dashboard, set the same variable before `npm run build`.
- SYSTEM OFFLINE shows on the dashboard after 15 s of silence. The matching *alert* is raised by the Telegram notifier, so it only appears in the alert log when Telegram is set up.
- In virtual-box mode, the bench reports lamps and siren directly. With the real Pi, the bench is only the picture in front of the camera, as before.
- The 3D model is a concept. Its proportions are illustrative (see `website/js/model3d.js`).
