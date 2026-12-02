"""Per-epoch features of the sleep stage models, the reference for stageFeatures.ts and stageBeats.ts.

Two window modes. Night: a window of half width w covers the epochs k - w to k + w, for a finished night. Live: it covers
k - 2w to k, and every reference (median, spread, rank) uses the epochs so far, for a night in progress.
"""
import math

import numpy as np

from stage_data import EPOCH_S, clean_rr

MIN_VALID_S = 10
HR_SCALE_FLOOR = 1.0
MOTION_FLOOR_G = 1e-4
LOG_OFFSET = 0.1
ACTIVE_RATIO = 2.0
STILL_RATIO = 6.0
QUIET_CAP = 120
HOURS_CAP = 8.0
HOURS_START_CAP = 1.5
MAD_SCALE = 1.4826
BASE_W = 120
VARIANCE_FLOOR = 1e-12

FS = 2.0
SPECTRUM_S = 64
SPECTRUM_N = int(SPECTRUM_S * FS)
SPECTRUM_MIN_SHARE = 0.8
FREQS = [f / 100 for f in range(4, 41)]
HF_FROM, HF_TO, LF_TO, VLF_TO = 11, 37, 11, 4
PEAK_BINS = 2
MAX_BEAT_GAP_S = 4.0
ANCHOR_EARLY_S = 1.0
ANCHOR_LATE_S = 2.0
MIN_BEATS_PER_EPOCH = 10
MIN_BEAT_EPOCHS = 60
BEAT_Z_CAP = 5.0
BEAT_MAD_FLOOR = 1e-3
RANK_DIGITS = 9

HR_FEATURES = ["hr_2m", "hr_10m", "hr_min_5m", "hr_max_5m",
               "sd_2m", "sd_2m_rank", "sd_5m", "sd_5m_rank", "sd_10m", "sd_10m_rank", "sd_20m", "sd_20m_rank",
               "step_5m", "step_5m_rank", "step_10m", "step_10m_rank", "spread", "spread_5m", "spread_15m", "level_rank",
               "hours", "hours_start", "fraction"]
MOTION_FEATURES = ["m_0", "m_1m", "m_2m", "m_5m", "m_10m", "m_20m", "m_60m", "m_max_3m", "m_max_10m", "active_10m", "active_30m",
                   "quiet_before", "still_before", "quiet_after", "still_after"]
BEAT_FEATURES = [f"{name}_{w}" for name in ("hf", "lf", "lfhf", "vlf", "peak", "entropy") for w in ("2m", "5m", "15m")] + [
    "breath_2m", "breath_5m", "breath_sd_2m", "breath_sd_5m", "breath_sd_10m",
    "sdnn_2m", "rmssd_2m", "ratio_2m", "rr_2m", "sdnn_5m", "rmssd_5m", "ratio_5m", "rr_5m"]
NIGHT_ONLY = {"fraction", "quiet_after", "still_after"}


def feature_names(live):
    return [[n for n in block if not (live and n in NIGHT_ONLY)] for block in (HR_FEATURES, MOTION_FEATURES, BEAT_FEATURES)]


def median(values):
    s = np.sort(values[np.isfinite(values)])
    n = len(s)
    if n == 0:
        return math.nan
    return float(s[n // 2]) if n % 2 == 1 else float((s[n // 2 - 1] + s[n // 2]) / 2)


def bounds(k_count, w, live):
    k = np.arange(k_count)
    low = np.maximum(k - (2 * w if live else w), 0)
    high = np.minimum(k if live else k + w, k_count - 1) + 1
    return low, high


def win_sum(x, w, live):
    sums = np.concatenate([[0.0], np.cumsum(x)])
    low, high = bounds(len(x), w, live)
    return sums[high] - sums[low]


def win_mean(x, w, live):
    ok = np.isfinite(x)
    n = win_sum(ok.astype(float), w, live)
    total = win_sum(np.where(ok, x, 0.0), w, live)
    return np.where(n > 0, total / np.maximum(n, 1), np.nan)


def win_sd(x, w, live):
    if not np.isfinite(x).any():
        return np.full(len(x), np.nan)
    y = x - np.nanmean(x)
    mean, square = win_mean(y, w, live), win_mean(y * y, w, live)
    variance = square - mean * mean
    return np.sqrt(np.where(variance < VARIANCE_FLOOR, variance * 0, variance))


def win_each(x, w, live, fn):
    low, high = bounds(len(x), w, live)
    out = np.full(len(x), np.nan)
    for k in range(len(x)):
        piece = x[low[k]:high[k]]
        piece = piece[np.isfinite(piece)]
        if len(piece):
            out[k] = fn(piece)
    return out


def rank(x):
    """Values are rounded first, so values that are equal but for rounding error tie in every implementation."""
    x = np.round(x, RANK_DIGITS)
    ok = np.isfinite(x)
    s = np.sort(x[ok])
    out = np.full(len(x), np.nan)
    if len(s):
        out[ok] = (np.searchsorted(s, x[ok], "left") + np.searchsorted(s, x[ok], "right")) / (2 * len(s))
    return out


def since(flags):
    out = np.zeros(len(flags))
    run = 0
    for k, flag in enumerate(flags):
        run = 0 if flag else min(run + 1, QUIET_CAP)
        out[k] = run
    return np.log(1 + out)


def epoch_series(hr, motion):
    k_count = len(hr) // EPOCH_S
    out = {"hr": np.full(k_count, np.nan), "spread": np.full(k_count, np.nan), "motion": np.full(k_count, np.nan)}
    for k in range(k_count):
        h = hr[k * EPOCH_S:(k + 1) * EPOCH_S]
        h = h[np.isfinite(h)]
        m = motion[k * EPOCH_S:(k + 1) * EPOCH_S]
        m = m[np.isfinite(m)]
        if len(h) >= MIN_VALID_S:
            mean = float(np.sum(h)) / len(h)
            out["hr"][k] = mean
            out["spread"][k] = math.sqrt(max(float(np.sum((h - mean) ** 2)) / len(h), 0.0))
        if len(m) >= MIN_VALID_S:
            out["motion"][k] = float(np.sum(m)) / len(m)
    return out


def place_beats(second, rr):
    """Beat times from whole-second stamps: a running sum, anchored again when it leaves the stamped second."""
    times, joined = np.zeros(len(rr)), np.zeros(len(rr), bool)
    before = -math.inf
    for i in range(len(rr)):
        t = before + rr[i] / 1000
        joined[i] = second[i] - ANCHOR_EARLY_S <= t <= second[i] + ANCHOR_LATE_S
        before = t if joined[i] else max(second[i] + 0.5, before + 0.001)
        times[i] = before
    return times, joined


def tachogram(times, rr, accepted, seconds):
    grid = (np.arange(int(seconds * FS)) + 0.5) / FS
    t, v = times[accepted], rr[accepted]
    if len(t) < MIN_BEATS_PER_EPOCH:
        return np.full(len(grid), np.nan)
    y = np.interp(grid, t, v)
    idx = np.searchsorted(t, grid, side="left")
    inside = (idx > 0) & (idx < len(t))
    before, after = t[np.maximum(idx - 1, 0)], t[np.minimum(idx, len(t) - 1)]
    y[~inside | (after - before > MAX_BEAT_GAP_S)] = np.nan
    return y


def beat_raw(second, rr, k_count, live):
    """Raw beat measures per epoch, or None without beats."""
    if len(rr) == 0:
        return None
    rr = np.asarray(rr, float)
    accepted = clean_rr(rr)
    times, joined = place_beats(second, rr)
    y = tachogram(times, rr, accepted, k_count * EPOCH_S)
    n = np.arange(SPECTRUM_N)
    hann = 0.5 - 0.5 * np.cos(2 * np.pi * n / (SPECTRUM_N - 1))
    angle = 2 * np.pi * np.outer(FREQS, n) / FS
    cos, sin = np.cos(angle), np.sin(angle)
    centre = (SPECTRUM_N - 1) / 2
    den = float(np.sum((n - centre) ** 2))
    raw = {name: np.full(k_count, np.nan) for name in ("hf", "lf", "lfhf", "vlf", "peak", "entropy", "breath")}
    weights = np.array(FREQS[HF_FROM:HF_TO]) ** 2
    per = int(EPOCH_S * FS)
    for k in range(k_count):
        end = (k + 1) * per if live else k * per + per // 2 + SPECTRUM_N // 2
        piece = np.full(SPECTRUM_N, np.nan)
        low, high = max(end - SPECTRUM_N, 0), min(end, len(y))
        if high > low:
            piece[low - (end - SPECTRUM_N):high - (end - SPECTRUM_N)] = y[low:high]
        ok = np.isfinite(piece)
        if ok.sum() < SPECTRUM_MIN_SHARE * SPECTRUM_N:
            continue
        mean = float(np.sum(piece[ok])) / int(ok.sum())
        s = np.where(ok, piece - mean, 0.0)
        slope = float(np.sum((n - centre) * s)) / den
        s = (s - slope * (n - centre)) * hann
        power = (cos @ s) ** 2 + (sin @ s) ** 2
        hf, lf, vlf = float(np.sum(power[HF_FROM:HF_TO])), float(np.sum(power[:LF_TO])), float(np.sum(power[:VLF_TO]))
        raw["hf"][k], raw["lf"][k] = math.log(hf + 1), math.log(lf + 1)
        raw["lfhf"][k] = raw["lf"][k] - raw["hf"][k]
        raw["vlf"][k] = math.log(vlf + 1) - math.log(lf + hf + 1)
        breath = power[HF_FROM:HF_TO] * weights
        total = float(np.sum(breath)) + 1e-9
        top = int(np.argmax(breath))
        raw["breath"][k] = FREQS[HF_FROM + top]
        raw["peak"][k] = float(np.sum(breath[max(0, top - PEAK_BINS):top + PEAK_BINS + 1])) / total
        share = breath / total + 1e-12
        raw["entropy"][k] = -float(np.sum(share * np.log(share)))
    epoch = np.floor(times / EPOCH_S).astype(int)
    inside = (epoch >= 0) & (epoch < k_count)
    beats = {name: np.zeros(k_count) for name in ("n", "sum", "square", "pairs", "diff")}
    pick = inside & accepted
    np.add.at(beats["n"], epoch[pick], 1)
    np.add.at(beats["sum"], epoch[pick], rr[pick])
    np.add.at(beats["square"], epoch[pick], rr[pick] ** 2)
    pair = np.zeros(len(rr), bool)
    pair[1:] = accepted[1:] & accepted[:-1] & joined[1:] & inside[1:]
    step = np.concatenate([[0.0], np.diff(rr)])
    np.add.at(beats["pairs"], epoch[pair], 1)
    np.add.at(beats["diff"], epoch[pair], step[pair] ** 2)
    out = {}
    for name in ("hf", "lf", "lfhf", "vlf", "peak", "entropy"):
        for w, label in ((2, "2m"), (5, "5m"), (15, "15m")):
            out[f"{name}_{label}"] = win_mean(raw[name], w, live)
    for w, label in ((2, "2m"), (5, "5m")):
        out[f"breath_{label}"] = win_each(raw["breath"], w, live, median)
    for w, label in ((2, "2m"), (5, "5m"), (10, "10m")):
        out[f"breath_sd_{label}"] = np.log(win_sd(raw["breath"], w, live) + 0.005)
    for w, label in ((2, "2m"), (5, "5m")):
        need = MIN_BEATS_PER_EPOCH * (2 * w + 1)
        n_b, total, square = (win_sum(beats[name], w, live) for name in ("n", "sum", "square"))
        pairs, diff = win_sum(beats["pairs"], w, live), win_sum(beats["diff"], w, live)
        with np.errstate(invalid="ignore", divide="ignore"):
            mean = np.where(n_b >= need, total / n_b, np.nan)
            sdnn = np.log(np.sqrt(np.maximum(np.where(n_b >= need, square / n_b, np.nan) - mean * mean, 0.0)) + 1)
            rmssd = np.log(np.sqrt(np.where(pairs >= need, diff / pairs, np.nan)) + 1)
        out[f"sdnn_{label}"], out[f"rmssd_{label}"], out[f"ratio_{label}"], out[f"rr_{label}"] = sdnn, rmssd, sdnn - rmssd, mean
    return out


def raw_features(series, second, rr, live):
    hr, spread = series["hr"], series["spread"]
    base = win_each(hr, BASE_W, live, median)
    delta = hr - base
    step = np.concatenate([[np.nan], np.abs(np.diff(hr))])
    log_spread = np.log(spread + LOG_OFFSET)
    raw = {"delta": delta, "hr_2m": win_mean(delta, 2, live), "hr_10m": win_mean(delta, 10, live),
           "hr_min_5m": win_each(hr, 5, live, np.min) - base, "hr_max_5m": win_each(hr, 5, live, np.max) - base,
           "log_spread": log_spread, "spread": log_spread, "spread_5m": win_mean(log_spread, 5, live),
           "spread_15m": win_mean(log_spread, 15, live), "level": win_mean(hr, 5, live)}
    for w, label in ((2, "2m"), (5, "5m"), (10, "10m"), (20, "20m")):
        raw[f"sd_{label}"] = np.log(win_sd(hr, w, live) + LOG_OFFSET)
    for w, label in ((5, "5m"), (10, "10m")):
        raw[f"step_{label}"] = np.log(win_mean(step, w, live) + LOG_OFFSET)
    raw["motion"], raw["scored"] = series["motion"], np.isfinite(hr) & np.isfinite(series["motion"])
    raw["hr"] = hr
    raw["beats"] = beat_raw(second, rr, len(hr), live)
    return raw


def motion_features(motion, live):
    k_count = len(motion)
    middle = max(median(motion), MOTION_FLOOR_G)
    level = np.log(motion / middle + LOG_OFFSET)
    active = np.where(np.isfinite(motion), (motion > ACTIVE_RATIO * middle).astype(float), np.nan)
    moving, big = active == 1, motion > STILL_RATIO * middle
    out = {"m_0": level, "quiet_before": since(moving), "still_before": since(big),
           "quiet_after": since(moving[::-1])[::-1], "still_after": since(big[::-1])[::-1],
           "m_max_3m": win_each(level, 3, live, np.max), "m_max_10m": win_each(level, 10, live, np.max),
           "active_10m": win_mean(active, 10, live), "active_30m": win_mean(active, 30, live)}
    for w, label in ((1, "m_1m"), (2, "m_2m"), (5, "m_5m"), (10, "m_10m"), (20, "m_20m"), (60, "m_60m")):
        out[label] = win_mean(level, w, live)
    return out


def features(raw, upto, live, first=0):
    """Feature rows first..upto-1 with every reference taken over the epochs 0..upto-1; NaN where a value is missing."""
    cut = {name: value[:upto] for name, value in raw.items() if name != "beats"}
    scale = max(MAD_SCALE * median(np.abs(cut["delta"])), HR_SCALE_FLOOR) if np.isfinite(cut["delta"]).any() else math.nan
    f = {name: cut[name] / scale for name in ("hr_2m", "hr_10m", "hr_min_5m", "hr_max_5m")}
    for name in ("sd_2m", "sd_5m", "sd_10m", "sd_20m", "step_5m", "step_10m"):
        f[name] = cut[name] - median(cut[name])
        f[name + "_rank"] = rank(cut[name])
    middle = median(cut["log_spread"])
    for name in ("spread", "spread_5m", "spread_15m"):
        f[name] = cut[name] - middle
    f["level_rank"] = rank(cut["level"])
    hours = (np.arange(upto) + 0.5) * EPOCH_S / 3600
    f["hours"], f["hours_start"], f["fraction"] = np.minimum(hours, HOURS_CAP), np.minimum(hours, HOURS_START_CAP), (np.arange(upto) + 0.5) / upto
    if np.isfinite(cut["motion"]).any():
        f.update(motion_features(cut["motion"], live))
    else:
        f.update({name: np.full(upto, np.nan) for name in MOTION_FEATURES})
    f.update(beat_features(raw["beats"], upto))
    names = [n for block in feature_names(live) for n in block]
    return np.column_stack([f[n] for n in names])[first:]


def beat_features(beats, upto):
    if beats is None:
        return {name: np.full(upto, np.nan) for name in BEAT_FEATURES}
    table = np.column_stack([beats[name][:upto] for name in BEAT_FEATURES])
    complete = np.isfinite(table).all(axis=1)
    if complete.sum() < MIN_BEAT_EPOCHS:
        return {name: np.full(upto, np.nan) for name in BEAT_FEATURES}
    out = {}
    for j, name in enumerate(BEAT_FEATURES):
        v = np.where(complete, table[:, j], np.nan)
        middle = median(v)
        spread = MAD_SCALE * median(np.abs(v - middle))
        out[name] = np.clip((v - middle) / max(spread, BEAT_MAD_FLOOR), -BEAT_Z_CAP, BEAT_Z_CAP)
    return out
