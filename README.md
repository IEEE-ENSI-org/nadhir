<p align="center"><img src="docs/assets/banner.png" alt="NADHIR: watch the substation without touching it, alert the right person, and escalate if nobody answers" width="760"></p>

<p align="center"><b>TSYP14 AOTN Challenge</b> · Pillar <b>Industry</b> · Team <b>The Architects</b>, IEEE ENSI Student Branch</p>

<p align="center">
<a href="https://nadhir-app.tech">Website</a> ·
<a href="https://dashboard.nadhir-app.tech">Dashboard</a> ·
<a href="https://dashboard.nadhir-app.tech/bench.html">Test bench (no login)</a>
</p>

It is 2 a.m. and the factory is empty. In the transformer substation, the oil temperature climbs past its limit. A red lamp lights up and the siren sounds, but there is nobody in the building to hear it. The equipment detected the problem. It had no way to tell anyone.

NADHIR is a small box that watches the equipment already in the room. A camera reads the dials and lamps, a microphone recognises the siren, and the right people get an alert on their phone. If nobody answers, it escalates.

**Nothing is wired into the transformer.** The box only looks and listens, so the certified installation is not modified. And when a dial can't be read, NADHIR says "check needed": **it never invents a value**.

<p align="center"><img src="docs/assets/dashboard-overview.png" alt="NADHIR dashboard in the INTERVENE NOW state: oil temperature 104.2 °C, red alarm lamp on, siren detected, and the alert in the log" width="760"></p>
<p align="center"><sub>The dashboard with simulated data: oil above its limit, red lamp on and siren detected.</sub></p>

## Contents
1. [What it does](#what-it-does)
2. [How it works](#how-it-works)
3. [Run it](#run-it)
4. [Results](#results)
5. [Tests](#tests)
6. [Limitations](#limitations)
7. [Repository](#repository)
8. [Our contribution](#our-contribution)
9. [Disclosures](#disclosures)

## What it does
| | Feature | Example |
|---|---|---|
| **F1** | Reads analog dials with a camera | A needle at 108 °C is read as 108.1 °C, with a confidence score |
| **F2** | Sees alarm lamps | Red or orange lamp lit: an alarm signal. Green lamp lit: "running" |
| **F3** | Recognises the site's own siren | Detected about 2 s after it starts. A different siren is ignored |
| **F4** | Decides on site, with clear rules | One signal: WATCH. Limit reached, or two signals together: INTERVENE NOW |
| **F5** | Alerts the right people, then escalates | Guard and electrician at once, then maintenance manager, then plant manager |
| **F6** | Loses no reading when the network drops | 234 readings waited on the box during a cut, then all arrived in order |
| **F7** | Reports its own silence | No reading for 2 min: the server sends SYSTEM OFFLINE |
| **F8** | Serves several customers from one server | Each customer sees only their own substations, in English or French |

## How it works
```mermaid
flowchart LR
    subgraph SITE["Substation: no video leaves the site"]
        CAM["Camera"] --> VIS["Vision<br/>dials + lamps"]
        MIC["Microphone"] --> SND["Siren match"]
        VIS --> RULES["Rules"]
        SND --> RULES
        RULES --> LED["LEDs + buzzer<br/>work without internet"]
        RULES --> Q[("Offline queue")]
    end
    subgraph SERVER["Server"]
        API["Flask API"] --> DB[("SQLite")]
        API --> NOT["Notifier"]
        API --> DASH["React dashboard"]
    end
    Q -- "HTTPS, one token per box" --> API
    NOT -- "Telegram" --> PEOPLE["Guard, electrician,<br/>managers"]
    PEOPLE -- "replies" --> NOT
```

- **Vision** (`vision/`, Python): three small YOLOv8n models find the dial, place four points on it (centre, needle tip, start and end of the scale) and detect lamps. Geometry turns the needle angle into a value, using a one-time calibration of each dial.
- **Siren match** (`alarm-listener/`, Python): compares the sound's fingerprint with a recording of the site's own alarm. It is signal matching, not a trained model.
- **Box** (`box/`, Python on a Raspberry Pi 4): runs the loop, applies the rules, drives the LEDs and buzzer, queues readings, reports its health every minute and updates itself, with rollback if an update fails.
- **Server** (`dashboard/backend/`, Flask + SQLite): stores each customer's data separately and sends the alerts. Because the server sends them, a dead box is still reported.
- **Dashboard** (`dashboard/frontend/`, React): live state, history, alerts and their outcome, settings, morning review and monthly PDF report.
- **Website** (`website/`): landing page with an interactive 3D substation.

### The decision rules
| State | When | Who is told |
|---|---|---|
| **NORMAL** | Nothing unusual | Nobody |
| **WATCH** | One signal: a dial above its watch level or rising too fast, an alarm lamp lit, **or** the siren | The electrician only. Silent at night |
| **INTERVENE NOW** | A dial at its limit, **or** two different signals together | Guard and electrician at the same time, then escalation |
| **SYSTEM OFFLINE** | The box has gone silent | Same as INTERVENE NOW |

### What happens when nobody answers
```mermaid
sequenceDiagram
    autonumber
    participant B as Box
    participant S as Server
    participant G as Guard
    participant E as Electrician
    participant M as Managers
    B->>S: INTERVENE NOW (oil above limit + siren)
    S->>G: "Do NOT enter the room. Check from the outside."
    S->>E: values, trend, lamps and siren
    G-->>S: 1 = nothing visible, 2 = smoke, smell or noise
    Note over S: the guard's reply is shared,<br/>but escalation continues
    S->>E: no answer after 5 min: urgent second message
    S->>M: still no answer: maintenance manager, then plant manager
    E-->>S: acknowledge: escalation stops
    E-->>S: COMING, WATCH or FALSE ALARM
```

Full rules, replies and languages: [`ALERTS.md`](ALERTS.md).

## Run it
This runs the dashboard on one computer with a **simulated substation**: no camera, microphone or Raspberry Pi needed. You need Python 3 and Node.js 18+.

**1. API** (port 8080)
```bash
git clone https://github.com/IEEE-ENSI-org/nadhir.git && cd nadhir/dashboard/backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python api.py create-user admin      # once: asks for a password, 8 characters or more
.venv/bin/python api.py
```

**2. Simulator**, in a second terminal (control page: http://localhost:5001)
```bash
cd nadhir/dashboard/backend
API_URL=http://127.0.0.1:8080 .venv/bin/python simulator.py
```

**3. Dashboard**, in a third terminal (http://localhost:5173)
```bash
cd nadhir/dashboard/frontend
npm install
npm run dev
```

**Try it:** log in, open the simulator's control page and choose a scenario.

| Scenario | What the dashboard shows |
|---|---|
| `normal` | NORMAL |
| `drift` | Oil temperature climbs, then WATCH |
| `limit` | Oil above its limit, red lamp and siren: INTERVENE NOW |
| `unreadable` | "Check needed" in place of a value |
| `silent` | SYSTEM OFFLINE after 30 s |

<p align="center"><img src="docs/assets/dashboard-instrument.png" alt="Instrument Detail page: oil temperature history, drifting up from 70 °C and then passing the 100 °C limit" width="760"></p>

The simulator's alerts are not sent on Telegram. To set up the bot and send a test alert, see [`ALERTS.md`](ALERTS.md).

**With real sensors:** [`box/README.md`](box/README.md) (camera and microphone on a computer), [`RASPBERRY_PI.md`](RASPBERRY_PI.md) (the box), [`TESTING_WINDOWS.md`](TESTING_WINDOWS.md) (Windows with an NVIDIA GPU). **Your own server:** [`deploy/README.md`](deploy/README.md).

## Results
### On the hardware
Measured by the team on a Raspberry Pi 4, with gauge **pictures** as input instead of a live camera.

| Test | Result |
|---|---|
| Gauge picture → INTERVENE NOW → Telegram on the electrician's phone | about 14 s |
| "False alarm" pressed on the phone | escalation stopped; first response recorded at 70 s |
| Network cut | 234 readings queued, all delivered in order |
| Over-the-air update | installed by the box on its own, which kept running |

### Reading dials
<p align="center"><img src="docs/assets/test-bench.png" alt="The test bench: three drawn gauges for oil temperature, winding temperature and pressure" width="760"></p>
<p align="center"><sub>The test bench draws gauges with known values, so each reading can be checked.</sub></p>

On rendered gauges like these, the models read within **0.2 %** of the true value.

| Model | Job | Test images | Precision | Recall | mAP50 |
|---|---|---|---|---|---|
| **G** | Find the dial | 68 | 0.999 | 1.000 | 0.995 |
| **K** | Place the four points | 967 | 0.819 | 0.781 | 0.799 |
| **B** | Lamp on or off | 60 | 0.963 | 0.972 | 0.988 |

The test set for **B** is very small and made of close-ups of 5 mm LEDs, so its score says little about real panel lamps. Method and full results: [`vision/README.md`](vision/README.md).

### Recognising the siren
| Sound | Result |
|---|---|
| The site's recorded alarm, through a small speaker with room noise | detected in about 2 s |
| A different siren | ignored |
| The same alarm, 3 % higher in pitch | **missed**, so each site must record its own unit |

## Tests
```bash
bash tests/run_all.sh        # 42 tests and the translation check, a few seconds
```

| File | Tests | What it proves |
|---|---|---|
| `test_isolation.py` | 11 | A customer never sees or changes another customer's data |
| `test_alert_flow.py` | 11 | The right people are told, in the right order, and escalation stops when it should |
| `test_features.py` | 16 | Rules, outcomes, reports, alarm sounds, box health and updates |
| `test_outbox.py` | 4 | Nothing is lost or duplicated after a network cut |
| `check_translations.py` | | Every dashboard text has a French version |

GitHub Actions runs them on every push. They don't cover the camera, the microphone or the Raspberry Pi's pins, which were tried by hand.

## Limitations
- **Not tested in a real substation, and not validated for safety use.** No one outside the team has used it yet.
- **No live camera in the demo.** The webcam test on the Pi was stopped because the power supply was too weak, so the box was fed pictures.
- **Lamps need real photos.** In an informal test, a lit warning beacon was read as off.
- **Alerts use Telegram, not SMS or voice calls**, so people need a smartphone and internet. If the site loses its connection, only the LEDs and buzzer work there, and the server reports SYSTEM OFFLINE.
- **Each dial is calibrated by hand**, and its scale must be linear.
- **Built for a small number of customers:** SQLite and Flask's built-in server would need replacing to grow.

Next: real dials, lamps and sirens on site with a qualified electrician, then SMS and voice calls, a backup modem and battery.

## Repository
| Folder | What it is |
|---|---|
| [`vision/`](vision/README.md) | Dial and lamp reader, trained models and training notebooks |
| [`alarm-listener/`](alarm-listener/README.md) | Siren recognition |
| [`box/`](box/README.md) | The program on the Raspberry Pi, and its installer |
| [`dashboard/`](dashboard/README.md) | API, alerts, simulator and React dashboard |
| [`website/`](website/README.md) | Landing page with the 3D substation |
| [`deploy/`](deploy/README.md) | Server setup and backups |
| [`tests/`](tests/README.md) | Automated tests |
| [`docs/assets/`](docs/assets) | Images for this page |

## Our contribution
**Built by us:** the dial-reading method and the training of the three models, the siren matching, the box program with its offline queue and self-update, the decision rules, the server and its separation between customers, the alert and escalation flow, the dashboard, the simulator, the test bench and the website.

**Reused:** the pretrained YOLOv8n model, public image datasets, and the libraries below.

## Disclosures
| Type | Name | How we use it |
|---|---|---|
| Model | [YOLOv8n](https://github.com/ultralytics/ultralytics) (Ultralytics, AGPL-3.0) | Starting point of the three vision models |
| Dataset | Eight Roboflow Universe projects, listed in [`vision/README.md`](vision/README.md#datasets) | Training and testing. Their licences are still to be checked |
| API | [Telegram Bot API](https://core.telegram.org/bots/api) | Alerts and replies |
| Library | Flask, requests | Server |
| Library | React, Vite | Dashboard |
| Library | OpenCV, PyTorch, NumPy, SciPy, sounddevice | Vision and sound |
| Library | [three.js](https://threejs.org/) | 3D model on the website |
| Service | AWS, Caddy | Hosting and HTTPS |

**Licence:** not chosen yet. Ultralytics' AGPL-3.0 terms and the dataset licences need checking before NADHIR is distributed.

Built for the TSYP14 AOTN (Architects of the Noosphere) Challenge.
