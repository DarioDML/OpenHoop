"""Loaders for the sleep stage datasets. Each gives nights of 1 Hz heart rate and motion, beat intervals where the dataset has them,
and sleep stages.

Datasets, none of them part of this repository:
- sleep-accel v1.0.0 (Walch, PhysioNet 2019, https://doi.org/10.13026/hmhs-py35, ODC-BY 1.0): watch heart rate and wrist
  acceleration, no beat intervals.
- BOAS (López-Larraz et al., OpenNeuro ds005555, https://doi.org/10.18112/openneuro.ds005555.v1.1.3, CC0): finger pulse wave
  and head acceleration.
- HMC Sleep Staging v1.1 (Alvarez-Estevez and Rijsman, PhysioNet, https://doi.org/10.13026/t79q-fr32, CC-BY 4.0): ECG, no motion.
- BIDSleep v1.0.1 (Song, Zhang, Zhou and Dutta, PhysioNet 2026, https://doi.org/10.13026/rees-1092, ODC-BY 1.0): watch heart rate and wrist acceleration at
  home, several nights per person, stages from an EEG headband checked by one expert; no beat intervals.

`python -I packages/analytics/test/stage_data.py boas <folder>` (or `hmc <folder> [count]`) downloads one recording at a time with
curl, keeps the extracted signals under <folder>/extracted and deletes the recording. `bidsleep <folder>` reads each night out of
the remote zip over HTTP range requests, four at a time, and can be stopped and started again. Needs numpy and scipy. Not run in CI.
"""
import csv
import datetime
import io
import os
import re
import subprocess
import sys
import time
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from scipy.io import loadmat
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, resample_poly, sosfiltfilt

EPOCH_S = 30
HR_INTERP_GAP_S = 30
HR_BEAT_WINDOW_S = 6
RR_MIN_MS = 300
RR_MAX_MS = 2000
RR_ARTEFACT_BPM = 16
BOAS_URL = "https://s3.amazonaws.com/openneuro.org/ds005555/"
HMC_URL = "https://physionet-open.s3.amazonaws.com/hmc-sleep-staging/1.1/"
BIDSLEEP_URL = "https://physionet.org/content/bidsleep-dataset/get-zip/1.0.1/"
BIDSLEEP_CONNECTIONS = 4
BIDSLEEP_MAX_FILE_BYTES = 64 << 20
BIDSLEEP_MAX_START_GAP_S = 1500
BIDSLEEP_MIN_ASLEEP = 360
# Movement comes this long before the matching wake label: 80 s pooled over 240 nights (bootstrap 95 % interval 75 to 85 s),
# the same in both halves of a night; sleep-accel shows 0 s. Taken from movement against wake labels, not from a stage model.
BIDSLEEP_LABEL_LAG_S = 80
BIDSLEEP_MIN_COVERAGE = 0.8
WALCH_CLASS = {0: 0, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3}
AASM_CLASS = {0: 0, 1: 1, 2: 1, 3: 2, 4: 3}
HMC_STAGE = {"W": 0, "N1": 1, "N2": 2, "N3": 3, "R": 4}


def read_edf(path, wanted):
    with open(path, "rb") as f:
        head = f.read(256)
        header_bytes, records, duration, signals = int(head[184:192]), int(head[236:244]), float(head[244:252]), int(head[252:256])
        fields = f.read(signals * 256)

        def column(offset, width):
            return [fields[offset * signals + width * i:offset * signals + width * (i + 1)].decode("latin1").strip()
                    for i in range(signals)]

        labels = column(0, 16)
        phys_min, phys_max = [float(v) for v in column(104, 8)], [float(v) for v in column(112, 8)]
        dig_min, dig_max = [float(v) for v in column(120, 8)], [float(v) for v in column(128, 8)]
        per_record = [int(v) for v in column(216, 8)]
        starts = np.concatenate([[0], np.cumsum(per_record)])
        picked = [i for i, label in enumerate(labels) if label in wanted]
        parts = {i: [] for i in picked}
        f.seek(header_bytes)
        left = records
        while left > 0:
            block = np.frombuffer(f.read(min(600, left) * int(starts[-1]) * 2), dtype="<i2")
            got = len(block) // int(starts[-1])
            if got == 0:
                break
            block = block[:got * int(starts[-1])].reshape(got, -1)
            for i in picked:
                parts[i].append(block[:, starts[i]:starts[i + 1]].copy())
            left -= got
    out = {}
    for i in picked:
        raw = np.concatenate(parts[i]).reshape(-1).astype(np.float32)
        gain = (phys_max[i] - phys_min[i]) / (dig_max[i] - dig_min[i])
        out[labels[i]] = ((raw - dig_min[i]) * gain + phys_min[i], per_record[i] / duration)
    return out


def refine(values, k):
    if not 0 < k < len(values) - 1:
        return 0.0
    a, b, c = values[k - 1], values[k], values[k + 1]
    curve = a - 2 * b + c
    return float(np.clip(0.5 * (a - c) / curve, -0.5, 0.5)) if curve < 0 else 0.0


def segments(mask):
    edge = np.diff(mask.astype(int))
    first, last = np.flatnonzero(edge == 1) + 1, np.flatnonzero(edge == -1) + 1
    if len(first) and len(last) and last[0] < first[0]:
        last = last[1:]
    return zip(first, last)


def beats_from_pulse(x, fs):
    """Beat times: steepest upslope before each systolic peak (two moving averages, after Elgendi 2013)."""
    x = np.where(np.isfinite(x), x, 0.0).astype(float)
    x = x - np.median(x)
    spread = np.subtract(*np.percentile(x, [75, 25])) + 1e-9
    y = sosfiltfilt(butter(2, [0.5, 8], btype="band", fs=fs, output="sos"), np.clip(x, -15 * spread, 15 * spread))
    level = np.sqrt(np.maximum(uniform_filter1d(y * y, int(fs * 10)), 1e-12)) + 1e-6 * np.std(y) + 1e-9
    y = np.clip(y / level, -6, 6)
    z = np.clip(y, 0, None) ** 2
    above = uniform_filter1d(z, int(0.111 * fs)) > uniform_filter1d(z, int(0.667 * fs)) + 0.02 * z.mean()
    slope = np.gradient(y)
    out = []
    for a, b in segments(above):
        if b - a < 0.111 * fs:
            continue
        peak = a + int(np.argmax(y[a:b]))
        low = max(1, peak - int(0.3 * fs))
        if peak - low < 2:
            continue
        k = low + int(np.argmax(slope[low:peak]))
        t = (k + refine(slope, k)) / fs
        if not out or t - out[-1] >= 0.3:
            out.append(t)
    return np.array(out)


def beats_from_ecg(x, fs):
    x = x.astype(float) - np.median(x)
    top = np.subtract(*np.percentile(x, [99.5, 0.5])) + 1e-9
    y = sosfiltfilt(butter(2, [5, 25], btype="band", fs=fs, output="sos"), np.clip(x, -4 * top, 4 * top))
    energy = uniform_filter1d(np.gradient(y) ** 2, int(0.08 * fs))
    size = np.abs(y)
    peaks = []
    for a, b in segments(energy > 1.5 * uniform_filter1d(energy, int(2 * fs))):
        if b - a < 0.03 * fs:
            continue
        k = a + int(np.argmax(size[a:b]))
        if peaks and k - peaks[-1] < 0.3 * fs:
            if size[k] > size[peaks[-1]]:
                peaks[-1] = k
            continue
        peaks.append(k)
    return np.array([(k + refine(size, k)) / fs for k in peaks])


def clean_rr(rr):
    """The same rule as cleanRrRelative in rr.ts."""
    in_range = (rr >= RR_MIN_MS) & (rr <= RR_MAX_MS)
    padded = np.concatenate([np.full(3, np.nan), np.where(in_range, rr, np.nan), np.full(3, np.nan)])
    near = np.lib.stride_tricks.sliding_window_view(padded, 7)
    counts = np.sum(~np.isnan(near), axis=1)
    med = np.full(len(rr), np.nan)
    med[counts >= 4] = np.nanmedian(near[counts >= 4], axis=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        normal = in_range & (counts >= 4) & (np.abs(60000 / rr - 60000 / med) <= RR_ARTEFACT_BPM)
    padded = np.concatenate([np.zeros(2, bool), normal, np.zeros(2, bool)])
    return np.lib.stride_tricks.sliding_window_view(padded, 5).all(axis=1)


def hr_from_beats(ends, rr, accepted, seconds):
    """1 Hz heart rate like a wearable's: mean accepted interval of the last 6 s, rounded to a whole beat per minute."""
    t, v = ends[accepted], rr[accepted]
    sums = np.concatenate([[0.0], np.cumsum(v)])
    grid = np.arange(seconds) + 0.5
    low, high = np.searchsorted(t, grid - HR_BEAT_WINDOW_S, side="right"), np.searchsorted(t, grid, side="right")
    out = np.full(seconds, np.nan)
    ok = high - low >= 3
    out[ok] = np.round(60000 * (high - low)[ok] / (sums[high[ok]] - sums[low[ok]]))
    return out


def beat_night(night_id, person, source, beat_times, onset, stage, motion):
    asleep = np.flatnonzero((stage >= 1) & (stage <= 4))
    first, last = asleep[0], asleep[-1] + 1
    start, seconds = onset[first], int(last - first) * EPOCH_S
    rr = np.diff(beat_times) * 1000
    ends = beat_times[1:] - start
    hr = hr_from_beats(ends, rr, clean_rr(rr), seconds)
    inside = (ends >= 0) & (ends < seconds)
    mot = np.full(seconds, np.nan)
    if motion is not None:
        piece = motion[int(start):int(start) + seconds]
        mot[:len(piece)] = piece
    return {"id": night_id, "person": person, "source": source, "hr": hr, "motion": mot, "has_motion": motion is not None,
            "beat_s": np.floor(ends[inside]).astype(int), "rr": np.round(rr[inside]),
            "stage": np.array([AASM_CLASS.get(int(s), -1) for s in stage[first:last]])}


def second_motion(xyz):
    return float(np.mean(np.linalg.norm(xyz - xyz.mean(axis=0), axis=1)))


def hr_each_second(at, bpm, seconds):
    grid = np.arange(seconds) + 0.5
    hr = np.interp(grid, at, bpm)
    idx = np.searchsorted(at, grid)
    before, after = at[np.clip(idx - 1, 0, len(at) - 1)], at[np.clip(idx, 0, len(at) - 1)]
    hr[(after - before > HR_INTERP_GAP_S) | (grid < at[0]) | (grid > at[-1])] = np.nan
    return hr


def load_walch(folder):
    cache = os.path.join(folder, ".openhoop-cache")
    with open(os.path.join(folder, "SHA256SUMS.txt"), "r", encoding="ascii") as f:
        ids = sorted({line.split()[1].split("/")[1].split("_")[0] for line in f if "labels/" in line}, key=int)
    nights = []
    for sid in ids:
        labels = np.loadtxt(os.path.join(folder, "labels", f"{sid}_labeled_sleep.txt")).astype(int)
        asleep = np.flatnonzero(np.isin(labels[:, 1], [1, 2, 3, 4, 5]))
        first, last = int(labels[asleep[0], 0]), int(labels[asleep[-1], 0]) + EPOCH_S
        hr, mot = walch_signals(folder, cache, sid, first, last)
        stage = np.full(len(hr) // EPOCH_S, -1)
        for t, s in labels:
            k = (int(t) - first) // EPOCH_S
            if s in WALCH_CLASS and 0 <= k < len(stage) and (int(t) - first) % EPOCH_S == 0:
                stage[k] = WALCH_CLASS[int(s)]
        nights.append({"id": f"walch-{sid}", "person": f"walch-{sid}", "source": "walch", "hr": hr, "motion": mot, "has_motion": True,
                       "beat_s": np.zeros(0, int), "rr": np.zeros(0), "stage": stage})
    return nights


def walch_signals(folder, cache, sid, first, last):
    path = os.path.join(cache, f"{sid}.npz")
    if os.path.exists(path):
        z = np.load(path)
        return z["hr"], z["mot"]
    seconds = last - first
    rows = np.loadtxt(os.path.join(folder, "heart_rate", f"{sid}_heartrate.txt"), delimiter=",")
    rows = rows[(rows[:, 0] >= first - 600) & (rows[:, 0] <= last + 600)]
    hr = hr_each_second(rows[:, 0] - first, rows[:, 1], seconds)
    samples = []
    with open(os.path.join(folder, "motion", f"{sid}_acceleration.txt"), "r", encoding="ascii") as f:
        for line in f:
            parts = line.split()
            if len(parts) == 4 and first <= float(parts[0]) < last:
                samples.append([float(p) for p in parts])
    acc = np.array(samples).reshape(-1, 4)
    sec = np.floor(acc[:, 0]).astype(int) - first
    order = np.argsort(sec, kind="stable")
    sec, acc = sec[order], acc[order]
    edges = np.concatenate([[0], np.flatnonzero(np.diff(sec)) + 1, [len(sec)]])
    mot = np.full(seconds, np.nan)
    for a, b in zip(edges[:-1], edges[1:]):
        if b - a >= 5 and 0 <= sec[a] < seconds:
            mot[sec[a]] = second_motion(acc[a:b, 1:4])
    os.makedirs(cache, exist_ok=True)
    np.savez(path, hr=hr, mot=mot)
    return hr, mot


def load_bidsleep(root):
    nights = []
    folder = os.path.join(root, "extracted")
    for name in sorted(n for n in os.listdir(folder) if n.endswith(".npz") and ".part." not in n):
        z = np.load(os.path.join(folder, name))
        coded = np.array([AASM_CLASS.get(int(s), -1) for s in z["stage"]])
        asleep = np.flatnonzero(coded >= 1)
        at = z["hr_at"] + BIDSLEEP_LABEL_LAG_S
        order = np.argsort(at, kind="stable")
        if len(asleep) < BIDSLEEP_MIN_ASLEEP or len(order) < 2:
            continue
        first, last = asleep[0], asleep[-1] + 1
        hr = hr_each_second(at[order], z["hr"][order], len(coded) * EPOCH_S)[first * EPOCH_S:last * EPOCH_S]
        motion = np.concatenate([np.full(BIDSLEEP_LABEL_LAG_S, np.nan), z["mot"].astype(float)])[first * EPOCH_S:last * EPOCH_S]
        if np.mean(np.isfinite(hr) & np.isfinite(motion)) < BIDSLEEP_MIN_COVERAGE:
            continue
        nights.append({"id": f"bid-{name[7:-4]}", "person": f"bid-{name[7:].split('-')[0]}", "source": "bid", "hr": hr, "motion": motion,
                       "has_motion": True, "beat_s": np.zeros(0, int), "rr": np.zeros(0), "stage": coded[first:last]})
    return nights


def usable(night):
    accepted = clean_rr(night["rr"])
    return len(accepted) > 0 and np.mean(np.isfinite(night["hr"])) > 0.8 and accepted.mean() > 0.75


def load_boas(root):
    with open(os.path.join(root, "participants.tsv"), "r", encoding="utf-8") as f:
        person = {row["participant_id"]: row["pid"] for row in csv.DictReader(f, delimiter="\t")}
    nights = []
    folder = os.path.join(root, "extracted")
    for name in sorted(os.listdir(folder), key=lambda s: int(s.split("-")[1].split(".")[0])):
        rec = name[:-4]
        z = np.load(os.path.join(folder, name))
        beats = beats_from_pulse(z["pulse"].astype(np.float32) / 8, float(z["pulse_fs"]))
        if len(beats) < 1000:
            continue
        night = beat_night(rec, f"boas-{person[rec]}", "boas", beats, z["onset"], z["stage"], z["mot"] if "mot" in z.files else None)
        if usable(night):
            nights.append(night)
    return nights


def load_hmc(root):
    nights = []
    folder = os.path.join(root, "extracted")
    for name in sorted(os.listdir(folder)):
        z = np.load(os.path.join(folder, name))
        if len(z["beats"]) < 1000 or np.sum((z["stage"] >= 1) & (z["stage"] <= 4)) < 240 or not np.allclose(np.diff(z["onset"]), EPOCH_S):
            continue
        night = beat_night(name[:-4], f"hmc-{name[:-4]}", "hmc", z["beats"], z["onset"], z["stage"], None)
        if usable(night):
            nights.append(night)
    return nights


def download(url, path):
    if os.path.exists(path):
        os.remove(path)
    for _ in range(8):
        done = subprocess.run(["curl", "-s", "-f", "-C", "-", "--connect-timeout", "20", "--speed-limit", "50000",
                               "--speed-time", "25", "-o", path, url], check=False)
        if done.returncode == 0:
            return True
        time.sleep(4)
    return False


def fetch_boas(root):
    tmp, out = os.path.join(root, "tmp"), os.path.join(root, "extracted")
    os.makedirs(tmp, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    for name in ("channels.tsv", "participants.tsv"):
        download(BOAS_URL + name, os.path.join(root, name))
    with open(os.path.join(root, "channels.tsv"), "r", encoding="utf-8") as f:
        channels = list(csv.DictReader(f, delimiter="\t"))
    for row in channels:
        rec, target = row["REC"], os.path.join(out, row["REC"] + ".npz")
        if row["PSG_PPG"] != "1" or os.path.exists(target):
            continue
        base = f"{BOAS_URL}{rec}/eeg/{rec}_task-Sleep_acq-"
        events, edf = os.path.join(tmp, "events.tsv"), os.path.join(tmp, "recording.edf")
        if not download(base + "psg_events.tsv", events) or not download(base + "psg_eeg.edf", edf):
            continue
        with open(events, "r", encoding="utf-8") as f:
            scored = list(csv.DictReader(f, delimiter="\t"))
        kept = {"onset": np.array([float(r["onset"]) for r in scored]), "stage": np.array([int(float(r["stage_hum"])) for r in scored])}
        signal = read_edf(edf, ["PSG_PULSE"])
        os.remove(edf)
        if "PSG_PULSE" not in signal:
            continue
        pulse, fs = signal["PSG_PULSE"]
        kept["pulse"] = np.clip(np.round(resample_poly(pulse, 1, 2) * 8), -32000, 32000).astype(np.int16)
        kept["pulse_fs"] = fs / 2
        if row["HB_IMU"] == "1" and download(base + "headband_eeg.edf", edf):
            axes = read_edf(edf, ["HB_IMU_1", "HB_IMU_2", "HB_IMU_3"])
            os.remove(edf)
            xyz = np.stack([axes[f"HB_IMU_{i}"][0] for i in (1, 2, 3)], axis=1)
            fs = int(axes["HB_IMU_1"][1])
            kept["mot"] = np.array([second_motion(xyz[s * fs:(s + 1) * fs]) for s in range(len(xyz) // fs)], dtype=np.float32) / 9.81
        np.savez_compressed(target, **kept)
        print(rec, flush=True)


def fetch_hmc(root, count):
    tmp, out = os.path.join(root, "tmp"), os.path.join(root, "extracted")
    os.makedirs(tmp, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    download(HMC_URL + "RECORDS", os.path.join(root, "RECORDS"))
    with open(os.path.join(root, "RECORDS"), "r", encoding="ascii") as f:
        ids = sorted({os.path.basename(line.strip()).split("_")[0].split(".")[0] for line in f if line.strip()})
    for rec in ids[:count]:
        target = os.path.join(out, rec + ".npz")
        scoring, edf = os.path.join(tmp, "scoring.txt"), os.path.join(tmp, "recording.edf")
        if os.path.exists(target) or not download(f"{HMC_URL}recordings/{rec}_sleepscoring.txt", scoring):
            continue
        if not download(f"{HMC_URL}recordings/{rec}.edf", edf):
            continue
        onset, stage = [], []
        with open(scoring, "r", encoding="latin1") as f:
            for line in f:
                parts = [p.strip() for p in line.split(",")]
                if len(parts) > 4 and parts[4].startswith("Sleep stage"):
                    onset.append(float(parts[2]))
                    stage.append(HMC_STAGE.get(parts[4].split()[-1], 8))
        signal = read_edf(edf, ["ECG"])
        os.remove(edf)
        if "ECG" in signal:
            ecg, fs = signal["ECG"]
            np.savez_compressed(target, onset=np.array(onset), stage=np.array(stage), beats=beats_from_ecg(ecg, fs))
            print(rec, flush=True)


class RemoteFile(io.RawIOBase):
    """A seekable file over HTTP range requests, so one night can be read out of the archive."""

    def __init__(self, url):
        super().__init__()
        self.url, self.at, self.body = url, 0, None
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as head:
            self.size = int(head.headers["Content-Length"])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        to = offset + (0, self.at, self.size)[whence]
        if to != self.at:
            self.drop()
        self.at = to
        return to

    def drop(self):
        if self.body is not None:
            self.body.close()
            self.body = None

    def close(self):
        self.drop()
        super().close()

    def readinto(self, buffer):
        if self.at >= self.size:
            return 0
        for attempt in range(8):
            try:
                if self.body is None:
                    ask = urllib.request.Request(self.url, headers={"Range": f"bytes={self.at}-"})
                    self.body = urllib.request.urlopen(ask, timeout=60)
                    if self.body.status != 206:
                        raise OSError(f"no range support, status {self.body.status}")
                piece = self.body.read(len(buffer))
                if not piece:
                    raise OSError("connection closed early")
                buffer[:len(piece)] = piece
                self.at += len(piece)
                return len(piece)
            except OSError:
                self.drop()
                if attempt == 7:
                    raise
                time.sleep(5 * (attempt + 1))
        return 0


def per_second_motion(lines, start, seconds):
    """Motion per whole second since start, from lines of time, x, y, z."""
    out = np.full(seconds, np.nan, dtype=np.float32)
    current, held = None, []
    for line in lines:
        parts = line.split(b",")
        try:
            t, xyz = float(parts[0]) - start, [float(p) for p in parts[1:4]]
        except ValueError:
            continue
        second = int(t // 1)
        if second != current:
            if current is not None and len(held) >= 5 and 0 <= current < seconds and np.isnan(out[current]):
                out[current] = second_motion(np.array(held))
            current, held = second, []
        if len(xyz) == 3:
            held.append(xyz)
    if current is not None and len(held) >= 5 and 0 <= current < seconds:
        out[current] = second_motion(np.array(held))
    return out


def us_eastern_offset_h(local):
    """Hours behind UTC in US Eastern time, by the rule in force since 2007; no time zone database needed."""
    march, november = datetime.datetime(local.year, 3, 8, 2), datetime.datetime(local.year, 11, 1, 2)
    summer_from = march + datetime.timedelta(days=(6 - march.weekday()) % 7)
    summer_to = november + datetime.timedelta(days=(6 - november.weekday()) % 7)
    return 4 if summer_from <= local < summer_to else 5


def read_small(archive, name):
    if archive.getinfo(name).file_size > BIDSLEEP_MAX_FILE_BYTES:
        raise ValueError(f"{name} is larger than expected")
    return archive.read(name)


def extract_bidsleep(archive, base, target):
    labels = loadmat(io.BytesIO(read_small(archive, base + "labels.mat")))
    hr = np.loadtxt(io.BytesIO(read_small(archive, base + "hr.csv")), delimiter=",", ndmin=2)
    if hr.shape[0] == 0 or hr.shape[1] < 2:
        raise ValueError("no heart rate")
    local = datetime.datetime.strptime(str(labels["recStart"][0]).strip(), "%Y-%m-%d %H:%M:%S")
    utc = local.replace(tzinfo=datetime.timezone.utc).timestamp()
    start = utc + 3600 * us_eastern_offset_h(local)
    if abs(start - hr[0, 0]) > BIDSLEEP_MAX_START_GAP_S:
        raise ValueError(f"heart rate starts {hr[0, 0] - start:.0f} s from the labels")
    expert, automatic = labels["expert_label"].ravel(), labels["dreem_label"].ravel()
    with archive.open(base + "motion.csv") as f:
        motion = per_second_motion(f, start, len(expert) * EPOCH_S)
    np.savez_compressed(target + ".part.npz", start=start, hr_at=hr[:, 0] - start, hr=hr[:, 1], mot=motion, stage=expert, automatic=automatic)
    os.replace(target + ".part.npz", target)


def fetch_bidsleep(root):
    """First night of everyone, then the second, and so on, so that a partial download still covers everyone."""
    out = os.path.join(root, "extracted")
    os.makedirs(out, exist_ok=True)

    def opened():
        return zipfile.ZipFile(io.BufferedReader(RemoteFile(BIDSLEEP_URL), 1 << 16))

    with opened() as archive:
        bases = [n[:-len("labels.mat")] for n in archive.namelist() if re.fullmatch(r".*/Bidslab\d+/\d+/labels\.mat", n)]
    bases.sort(key=lambda b: (int(b.split("/")[-2]), b.split("/")[-3]))

    def one(base):
        person, night = base.split("/")[-3:-1]
        target = os.path.join(out, f"{person}-{night}.npz")
        if os.path.exists(target):
            return
        try:
            with opened() as archive:
                extract_bidsleep(archive, base, target)
            print(person, night, flush=True)
        except Exception as error:
            print(person, night, "failed:", error, flush=True)

    with ThreadPoolExecutor(BIDSLEEP_CONNECTIONS) as pool:
        list(pool.map(one, bases))


if __name__ == "__main__":
    if sys.argv[1] == "boas":
        fetch_boas(sys.argv[2])
    elif sys.argv[1] == "hmc":
        fetch_hmc(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1000)
    elif sys.argv[1] == "bidsleep":
        fetch_bidsleep(sys.argv[2])
