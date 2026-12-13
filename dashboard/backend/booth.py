"""Booth demo account: a ready-to-show customer whose "box" is the test bench page.

    .venv/bin/python booth.py setup            # first time: account + login + box token + history
    .venv/bin/python booth.py reset            # between visitors: clear today's demo, keep the history
    .venv/bin/python booth.py reset --history  # rebuild the seeded history too
    .venv/bin/python booth.py token            # print the bench link again

Everything lives in its own customer ("NADHIR Live Demo", site "booth-demo"), so the real
customers and the shared "Demo" site are never touched. The login is `demo` (change with
--user); the password comes from NADHIR_PASSWORD or --password, otherwise one is generated.

The box token is kept in backend/.booth_token (git-ignored) so the bench link stays the same
across resets. Open the printed link once on the booth laptop: the bench remembers the token.
"""

import argparse
import math
import os
import random
import secrets
import sqlite3
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import api        # noqa: E402  (creates / migrates the database on import)
import auth       # noqa: E402
import tenancy    # noqa: E402

SITE_ID = "booth-demo"
CUSTOMER = "NADHIR Live Demo"
SITE_NAME = "Booth demo substation"
TOKEN_FILE = os.path.join(HERE, ".booth_token")
STEP_S = 110          # seeded history: one reading every 110 s (under the 120 s offline-alert gap)
CONTACTS = [          # name, role, phone (fake numbers), escalation order
    ("Sami (night guard)", "guard", "+21620000001", 1),
    ("Amine (on-call electrician)", "electrician", "+21620000002", 2),
    ("Leila (maintenance manager)", "maintenance_manager", "+21620000003", 3),
    ("Karim (plant manager)", "plant_manager", "+21620000004", 4),
]
THRESHOLDS = {"oil_temp": (85, 100, 3.0), "winding_temp": (105, 120, 3.0), "pressure": (2.0, 2.5, 0.5)}


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def connect():
    db = sqlite3.connect(api.DB_FILE, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def booth_token():
    if os.path.exists(TOKEN_FILE):
        return open(TOKEN_FILE).read().strip()
    token = secrets.token_urlsafe(32)
    with open(TOKEN_FILE, "w") as f:
        f.write(token)
    os.chmod(TOKEN_FILE, 0o600)
    return token


# ── account ──────────────────────────────────────────────────────────────
def ensure_account(db, user, password, language):
    site = db.execute("SELECT customer_id FROM sites WHERE site_id = ?", (SITE_ID,)).fetchone()
    if site:
        customer = site["customer_id"]
    else:
        customer = tenancy.create_customer(db, CUSTOMER)
        tenancy.create_site(db, customer, SITE_NAME, site_id=SITE_ID)
    db.execute("UPDATE sites SET setup_done = 1 WHERE site_id = ?", (SITE_ID,))   # skip the first-login screen
    # Short delays so escalation and SYSTEM_OFFLINE happen while the jury is watching.
    for key, value in (("escalation_delay_s", "60"), ("offline_timeout_s", "15"), ("offline_alert_s", "60")):
        db.execute("INSERT OR REPLACE INTO site_settings (site_id, key, value) VALUES (?,?,?)", (SITE_ID, key, value))
    for dial, (watch, limit, rise) in THRESHOLDS.items():
        db.execute("UPDATE instruments SET watch_threshold = ?, limit_threshold = ?, max_rise_per_min = ? "
                   "WHERE site_id = ? AND instrument_id = ?", (watch, limit, rise, SITE_ID, dial))
    if not db.execute("SELECT 1 FROM contacts WHERE site_id = ?", (SITE_ID,)).fetchone():
        db.executemany("INSERT INTO contacts (site_id, name, role, phone, escalation_order, language) "
                       "VALUES (?,?,?,?,?,?)", [(SITE_ID, *c, language) for c in CONTACTS])
    token = booth_token()
    db.execute("DELETE FROM devices WHERE site_id = ?", (SITE_ID,))
    tenancy.create_device(db, SITE_ID, "Virtual box (test bench)", token=token)
    db.execute("UPDATE devices SET version = 'booth-demo', last_seen_at = ? WHERE site_id = ?",
               (iso(datetime.now(timezone.utc)), SITE_ID))
    db.commit()

    existing = db.execute("SELECT customer_id FROM users WHERE username = ?", (user,)).fetchone()
    if existing and existing["customer_id"] != customer:
        sys.exit(f"The username '{user}' already belongs to another customer: pick another with --user")
    generated = False
    if password is None and not existing:
        password, generated = secrets.token_urlsafe(9), True
    if password:
        auth.set_user(db, user, password, customer_id=customer, role="admin")
        db.execute("UPDATE users SET language = ? WHERE username = ?", (language, user))
        db.commit()
    return token, password, generated


def clear(db, history):
    """Remove the booth site's readings and alerts (all of them, or only those since today 00:00 UTC)."""
    since = "0000" if history else iso(datetime.now(timezone.utc).replace(hour=0, minute=0, second=0))
    db.execute("DELETE FROM alerts WHERE site_id = ? AND created_at >= ?", (SITE_ID, since))
    db.execute("DELETE FROM readings WHERE site_id = ? AND ts >= ?", (SITE_ID, since))
    db.execute("DELETE FROM state_changes WHERE site_id = ? AND changed_at >= ?", (SITE_ID, since))
    db.commit()


# ── seeded history ───────────────────────────────────────────────────────
def seed_history(db, days):
    """Readings every STEP_S seconds up to 00:00 UTC today, with a handful of past alerts, so the
    charts, the alert log and the monthly report have something real-looking to show."""
    rnd = random.Random(7)
    end = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = end.replace(day=1)
    start = min(end - timedelta(days=days), month_start - timedelta(days=1))
    n_days = (end - start).days

    def day_at(days_ago, hour, minute=0):
        return end - timedelta(days=days_ago) + timedelta(hours=hour, minutes=minute)

    # (start, minutes, kind) — the shape of each past event
    events = [
        (day_at(min(11, n_days - 1), 14, 10), 50, "watch_drift"),
        (day_at(6, 2, 40), 25, "intervene"),
        (day_at(4, 21, 5), 4, "false_sound"),
        (day_at(2, 10, 0), 12, "offline"),
        (day_at(1, 15, 30), 35, "watch_drift"),
    ]

    def event_at(t):
        for t0, minutes, kind in events:
            if t0 <= t < t0 + timedelta(minutes=minutes):
                return kind, (t - t0).total_seconds() / (minutes * 60)
        return None, 0

    reading_rows, inst_rows, state_rows = [], [], []
    rid = (db.execute("SELECT COALESCE(MAX(reading_id), 0) FROM readings").fetchone()[0]) + 1
    prev_state, t = None, start
    snapshots = {}
    while t < end:
        kind, f = event_at(t)
        if kind == "offline":
            t += timedelta(seconds=STEP_S)
            continue
        hour = t.hour + t.minute / 60
        load = 0.5 + 0.5 * math.sin((hour - 9) / 24 * 2 * math.pi)        # daily load cycle, peak ~15:00
        oil = 58 + 16 * load + rnd.gauss(0, 0.5)
        pressure = 1.12 + 0.12 * load + rnd.gauss(0, 0.015)
        red = siren = False
        if kind == "watch_drift":
            oil = 80 + 9 * math.sin(f * math.pi) + rnd.gauss(0, 0.3)
        elif kind == "intervene":
            oil = 92 + 14 * math.sin(f * math.pi) + rnd.gauss(0, 0.3)
            red = siren = f > 0.25
        elif kind == "false_sound":
            siren = True
        winding = oil + 11 + 3 * load + rnd.gauss(0, 0.6)
        values = {"oil_temp": round(oil, 2), "winding_temp": round(winding, 2), "pressure": round(pressure, 3)}
        hits = [k for k, v in values.items() if v >= THRESHOLDS[k][1]]
        warns = [k for k, v in values.items() if THRESHOLDS[k][0] <= v < THRESHOLDS[k][1]]
        families = sum([bool(hits or warns), red, siren])
        state = "INTERVENE_NOW" if hits or families >= 2 else "WATCH" if families else "NORMAL"
        ts = iso(t)
        reading_rows.append((rid, SITE_ID, ts, ts, state, int(siren), round(rnd.uniform(0.9, 0.98), 2) if siren else 0.97))
        for k, v in values.items():
            unit = "bar" if k == "pressure" else "°C"
            inst_rows.append((rid, k, "OK", round(rnd.uniform(0.86, 0.97), 2), v, unit, "", None, None))
        for lamp, color, on in (("alarm_red", "red", red), ("alarm_orange", "orange", False),
                                ("run_green", "green", not red)):
            inst_rows.append((rid, lamp, "OK", round(rnd.uniform(0.88, 0.98), 2), None, None, "",
                              "on" if on else "off", color if on else None))
        if state != prev_state:
            state_rows.append((SITE_ID, ts, prev_state, state, None))
            snapshots.setdefault(kind, []).append((ts, rid, state))
        prev_state, rid, t = state, rid + 1, t + timedelta(seconds=STEP_S)

    db.executemany("INSERT INTO readings (reading_id, site_id, ts, received_at, system_state, siren_detected, "
                   "siren_confidence) VALUES (?,?,?,?,?,?,?)", reading_rows)
    db.executemany("INSERT INTO instrument_readings (reading_id, instrument_id, status, confidence, value, unit, "
                   "message, state, color) VALUES (?,?,?,?,?,?,?,?,?)", inst_rows)
    db.executemany("INSERT INTO state_changes (site_id, changed_at, old_state, new_state, reason) VALUES (?,?,?,?,?)",
                   state_rows)

    # Past alerts with replies and recorded outcomes (the "next morning" step).
    def alert(t0, level, trigger, replies, outcome, note):
        alert_id = f"D-{t0.strftime('%Y%m%d%H%M')}-{secrets.token_hex(3)}"
        snap = db.execute("SELECT reading_id FROM readings WHERE site_id = ? AND ts <= ? ORDER BY ts DESC LIMIT 1",
                          (SITE_ID, iso(t0 + timedelta(seconds=STEP_S * 3)))).fetchone()
        db.execute("INSERT INTO alerts (alert_id, site_id, level, created_at, trigger, outcome, outcome_category, "
                   "outcome_by, outcome_at, snapshot_reading_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
                   (alert_id, SITE_ID, level, iso(t0), trigger, api.OUTCOMES[outcome] + (f": {note}" if note else ""),
                    outcome, "demo", iso(t0 + timedelta(hours=8)), snap[0] if snap else None))
        for name, role, _, _ in CONTACTS:
            if role in ("guard", "electrician") and (level == "INTERVENE_NOW" or role == "electrician"):
                db.execute("INSERT INTO alert_recipients (alert_id, name, role, notified_at) VALUES (?,?,?,?)",
                           (alert_id, name, role, iso(t0 + timedelta(seconds=2))))
        for role, reply, after_s in replies:
            db.execute("INSERT INTO alert_responses (alert_id, role, reply, replied_at) VALUES (?,?,?,?)",
                       (alert_id, role, reply, iso(t0 + timedelta(seconds=after_s))))

    for t0, minutes, kind in events:
        if t0 < start:
            continue
        first = next((ts for ts, _, st in snapshots.get(kind, []) if st != "NORMAL"
                      and t0 <= datetime.fromisoformat(ts.replace("Z", "+00:00")) < t0 + timedelta(minutes=minutes)), None)
        at = datetime.fromisoformat(first.replace("Z", "+00:00")) if first else t0
        if kind == "watch_drift":
            alert(at, "WATCH", "oil_temp above watch threshold",
                  [("electrician", "1", 95), ("electrician", "WATCH", 140)],
                  "real_followup", "high load in the afternoon, fan check booked")
        elif kind == "intervene":
            alert(at, "INTERVENE_NOW", "oil_temp above limit + alarm_red lit + siren detected",
                  [("guard", "1", 48), ("electrician", "1", 70), ("electrician", "COMING", 85)],
                  "real_fixed", "cooling fan breaker had tripped, reset and load reduced")
        elif kind == "false_sound":
            alert(at, "WATCH", "siren detected",
                  [("electrician", "1", 60), ("electrician", "FALSE ALARM", 120)],
                  "false_sound", "a truck reversing alarm near the fence")
        elif kind == "offline":
            alert(t0 + timedelta(seconds=60), "SYSTEM_OFFLINE", "no signal for 60 s",
                  [("electrician", "1", 180)], "false_test", "planned power cut for maintenance")
    db.commit()
    return len(reading_rows)


# ── commands ─────────────────────────────────────────────────────────────
def bench_link(token, base):
    return f"{base.rstrip('/')}/bench.html#box={token}"


def main(argv=None):
    p = argparse.ArgumentParser(description="NADHIR booth demo account")
    p.add_argument("cmd", choices=("setup", "reset", "token"))
    p.add_argument("--user", default="demo", help="dashboard login (default: demo)")
    p.add_argument("--password", help="password (min 8). Default: NADHIR_PASSWORD, else generated on setup")
    p.add_argument("--language", choices=tenancy.LANGUAGES, default="en", help="dashboard and alert language")
    p.add_argument("--days", type=int, default=14, help="days of seeded history (always covers this month)")
    p.add_argument("--history", action="store_true", help="reset: also rebuild the seeded history")
    p.add_argument("--url", default="http://localhost:5173", help="where the dashboard is opened")
    a = p.parse_args(argv)

    db = connect()
    try:
        if a.cmd == "token":
            if not db.execute("SELECT 1 FROM sites WHERE site_id = ?", (SITE_ID,)).fetchone():
                sys.exit("No booth account yet: run  booth.py setup")
            print(bench_link(booth_token(), a.url))
            return
        exists = db.execute("SELECT 1 FROM sites WHERE site_id = ?", (SITE_ID,)).fetchone() is not None
        if a.cmd == "reset" and not exists:
            sys.exit("No booth account yet: run  booth.py setup")
        password = a.password or os.getenv("NADHIR_PASSWORD")
        if password is not None and len(password) < 8:
            sys.exit("The password must be at least 8 characters")
        token, password, generated = ensure_account(db, a.user, password if a.cmd == "setup" else None, a.language)
        rebuild = a.cmd == "setup" or a.history
        clear(db, history=rebuild)
        seeded = seed_history(db, a.days) if rebuild else 0
        print(f"Booth demo ready · customer '{CUSTOMER}', site {SITE_ID} '{SITE_NAME}'")
        if a.cmd == "setup":
            print(f"  Dashboard login : {a.user}" + (f" / {password}   (generated, write it down)" if generated else
                                                      "   (password as given)" if password else "   (password unchanged)"))
        if seeded:
            print(f"  History         : {seeded} readings + past alerts seeded up to today 00:00 UTC")
        else:
            print("  Cleared         : today's readings and alerts (history kept)")
        print(f"  Test bench      : {bench_link(token, a.url)}\n"
              "                    open it once on the booth laptop, then press 'Connect' (the token is remembered)")
    finally:
        db.close()


if __name__ == "__main__":
    main()
