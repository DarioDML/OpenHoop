"""Per-epoch inputs of the alternative finished-night stage model (stages.nn-ctx-hmm30s@3), the reference for stagesV3.ts.

The model reads the inputs of the standard night model (stage_features.py) plus:
- short movements inside each epoch (4),
- motion, heart rate and variability measures, each against the night itself (20),
- changes in the beat measures (4),
- the surrounding minutes: band means of a few inputs from 30 seconds to 15 minutes before and after (60, and 20 from the beats),
and a second network that reads the first network's log-probabilities over the 20 minutes around each epoch.
Night mode only: a finished night, every reference over the whole night.
"""
import numpy as np

from stage_data import EPOCH_S
from stage_features import (ACTIVE_RATIO, BASE_W, HOURS_CAP, HR_SCALE_FLOOR, LOG_OFFSET, MAD_SCALE, MOTION_FLOOR_G, epoch_series,
                            feature_names, median, rank, win_each, win_mean, win_sd)

MIN_VALID_S = 10
CTX_BANDS = [(-1, -1), (1, 1), (-3, -2), (2, 3), (-7, -4), (4, 7), (-15, -8), (8, 15), (-30, -16), (16, 30)]
CTX_SIGNALS = ["hr_2m", "sd_2m", "sd_5m", "level_rank", "m_0"]
BEAT_CTX_BANDS = [(-3, -2), (2, 3), (-8, -4), (4, 8)]
BEAT_CTX_SIGNALS = ["hf_2m", "lfhf_2m", "breath_sd_5m", "rmssd_2m", "ratio_2m"]
SECOND_BANDS = [(-1, -1), (1, 1), (-3, -2), (2, 3), (-8, -4), (4, 8), (-18, -9), (9, 18), (-40, -19), (19, 40)]

MOVE_NAMES = ["m_peak", "m_secs", "m_peak_3m", "m_burst_5m"]
NIGHT_NAMES = ["m_med_0", "m_p90_0", "m_0_rank", "m_5m_rank", "m_asym_5m", "m_med_5m",
               "hr_night_z", "hr_above_min_20m", "hr_above_min_60m", "hr_surge_0", "hr_asym_5m", "hr_asym_15m", "hr_skew_5m",
               "hr_peak_rank", "spread_rank",
               "sd_5m_asym", "sd_ratio_2_20", "spread_5m_rank", "sd_5m_floor_10m", "hours_left"]
BEAT_NAMES = ["hf_asym_5m", "lfhf_asym_5m", "rmssd_above_min_30m", "breath_sd_5m_rank"]
CTX_NAMES = [f"{s}_{a}_{b}" for s in CTX_SIGNALS + ["m_med_0"] for a, b in CTX_BANDS]
BEAT_CTX_NAMES = [f"{s}_{a}_{b}" for s in BEAT_CTX_SIGNALS for a, b in BEAT_CTX_BANDS]
MOTION_NAMES = set(MOVE_NAMES + NIGHT_NAMES[:6] + [n for n in CTX_NAMES if n.startswith("m_")])


def names():
    """Input columns in order: hr and motion of the standard model, the new inputs before the beats, the standard beats, the new beat inputs."""
    hr, motion, beats = feature_names(False)
    before = hr + motion + MOVE_NAMES + NIGHT_NAMES + CTX_NAMES
    return before, beats + BEAT_NAMES + BEAT_CTX_NAMES


def lead_lag(x, a, b):
    """Mean of the finite values of x[k+a..k+b] for each k, NaN when there are none."""
    n = len(x)
    ok = np.isfinite(x)
    values = np.concatenate([[0.0], np.cumsum(np.where(ok, x, 0.0))])
    counts = np.concatenate([[0.0], np.cumsum(ok.astype(float))])
    k = np.arange(n)
    low = np.clip(k + a, 0, n)
    high = np.maximum(np.clip(k + b + 1, 0, n), low)
    count = counts[high] - counts[low]
    return np.where(count > 0, (values[high] - values[low]) / np.maximum(count, 1.0), np.nan)


def per_epoch(values, k_count, fn):
    """fn over the finite values of each epoch's seconds, NaN with fewer than MIN_VALID_S."""
    out = np.full(k_count, np.nan)
    for k in range(k_count):
        v = values[k * EPOCH_S:(k + 1) * EPOCH_S]
        v = v[np.isfinite(v)]
        if len(v) >= MIN_VALID_S:
            out[k] = fn(v)
    return out


def percentile90(v):
    s = np.sort(v)
    pos = (len(s) - 1) * 0.9
    low = int(np.floor(pos))
    high = min(low + 1, len(s) - 1)
    return float(s[low] + (s[high] - s[low]) * (pos - low))


def new_inputs(hr1, motion1, base):
    """hr1, motion1: 1 Hz values of the night; base: the standard night inputs (features(..., live=False)).
    Returns (before_beats, after_beats) matrices of the new columns."""
    k_count = len(base)
    hr1, motion1 = hr1[:k_count * EPOCH_S], motion1[:k_count * EPOCH_S]
    series = epoch_series(hr1, motion1)
    all_names = [n for block in feature_names(False) for n in block]
    col = {n: base[:, i] for i, n in enumerate(all_names)}
    move = np.full((k_count, len(MOVE_NAMES)), np.nan)
    night = np.full((k_count, len(NIGHT_NAMES)), np.nan)
    if np.isfinite(series["motion"]).any():
        middle = max(median(series["motion"]), MOTION_FLOOR_G)
        peak = per_epoch(motion1, k_count, np.max)
        active = per_epoch(motion1, k_count, lambda v: float(np.sum(v > ACTIVE_RATIO * middle)) / len(v))
        move[:, 0] = np.log(np.maximum(peak, 0.0) / middle + LOG_OFFSET)
        move[:, 1] = active
        move[:, 2] = win_each(move[:, 0], 3, False, np.max)
        move[:, 3] = win_mean(active, 5, False)
        m_0 = np.log(np.maximum(series["motion"], 0.0) / middle + LOG_OFFSET)
        m_med_0 = np.log(np.maximum(per_epoch(motion1, k_count, median), 0.0) / middle + LOG_OFFSET)
        night[:, 0] = m_med_0
        night[:, 1] = np.log(np.maximum(per_epoch(motion1, k_count, percentile90), 0.0) / middle + LOG_OFFSET)
        night[:, 2] = rank(m_0)
        night[:, 3] = rank(win_mean(m_0, 5, False))
        night[:, 4] = lead_lag(m_0, 1, 5) - lead_lag(m_0, -5, -1)
        night[:, 5] = win_mean(m_med_0, 5, False)
    hr = series["hr"]
    if np.isfinite(hr).any():
        base_hr = win_each(hr, BASE_W, False, median)
        delta = hr - base_hr
        scale = max(MAD_SCALE * median(np.abs(delta)), HR_SCALE_FLOOR)
        middle_hr = median(hr)
        night_scale = max(MAD_SCALE * median(np.abs(hr - middle_hr)), HR_SCALE_FLOOR)
        hr_2m = win_mean(hr, 2, False)
        top = per_epoch(hr1, k_count, np.max)
        log_spread = np.log(series["spread"] + LOG_OFFSET)
        night[:, 6] = (hr - middle_hr) / night_scale
        night[:, 7] = (hr_2m - win_each(hr, 20, False, np.min)) / scale
        night[:, 8] = (hr_2m - win_each(hr, 60, False, np.min)) / scale
        night[:, 9] = (hr - win_mean(hr, 10, False)) / scale
        night[:, 10] = (lead_lag(delta, 1, 5) - lead_lag(delta, -5, -1)) / scale
        night[:, 11] = (lead_lag(delta, 1, 15) - lead_lag(delta, -15, -1)) / scale
        night[:, 12] = (win_each(hr, 5, False, np.max) + win_each(hr, 5, False, np.min) - 2.0 * hr_2m) / scale
        night[:, 13] = rank(top - hr)
        night[:, 14] = rank(log_spread)
        sd_2m = np.log(win_sd(hr, 2, False) + LOG_OFFSET)
        sd_5m = np.log(win_sd(hr, 5, False) + LOG_OFFSET)
        sd_20m = np.log(win_sd(hr, 20, False) + LOG_OFFSET)
        night[:, 15] = lead_lag(sd_5m, 1, 6) - lead_lag(sd_5m, -6, -1)
        night[:, 16] = sd_2m - sd_20m
        night[:, 17] = rank(win_mean(log_spread, 5, False))
        night[:, 18] = win_each(sd_5m, 10, False, np.min) - median(sd_5m)
    night[:, 19] = np.minimum((k_count - 0.5 - np.arange(k_count)) * EPOCH_S / 3600, HOURS_CAP)
    ctx = np.column_stack([lead_lag(s, a, b) for s in [col[n] for n in CTX_SIGNALS] + [night[:, 0]] for a, b in CTX_BANDS])
    beats = np.full((k_count, len(BEAT_NAMES)), np.nan)
    if np.isfinite(col["hf_2m"]).any():
        beats[:, 0] = lead_lag(col["hf_2m"], 1, 5) - lead_lag(col["hf_2m"], -5, -1)
        beats[:, 1] = lead_lag(col["lfhf_2m"], 1, 5) - lead_lag(col["lfhf_2m"], -5, -1)
        beats[:, 2] = col["rmssd_2m"] - win_each(col["rmssd_2m"], 30, False, np.min)
        beats[:, 3] = rank(col["breath_sd_5m"])
    beat_ctx = np.column_stack([lead_lag(col[s], a, b) for s in BEAT_CTX_SIGNALS for a, b in BEAT_CTX_BANDS])
    return np.hstack([move, night, ctx]), np.hstack([beats, beat_ctx])


def assemble(base, before, after):
    """The model's input row: standard hr and motion, new inputs, standard beats, new beat inputs."""
    at = len(feature_names(False)[0]) + len(feature_names(False)[1])
    return np.hstack([base[:, :at], before, base[:, at:], after])


def second_inputs(log_p, scored):
    """Inputs of the second network from the first network's log-probabilities (K x 4)."""
    k_count = len(log_p)
    lp = np.where(scored[:, None], log_p, np.nan)
    p = np.exp(log_p - log_p.max(axis=1, keepdims=True))
    p /= p.sum(axis=1, keepdims=True)
    seen = p[scored] if scored.any() else p
    cols = [lp, np.where(scored[:, None], p, np.nan)]
    cols += [np.column_stack([lead_lag(lp[:, c], a, b) for c in range(4)]) for a, b in SECOND_BANDS]
    cols += [np.broadcast_to(seen.mean(axis=0), (k_count, 4)), np.broadcast_to(seen.std(axis=0), (k_count, 4))]
    index = np.arange(k_count) + 0.5
    cols.append(np.column_stack([np.minimum(index * EPOCH_S / 3600, HOURS_CAP), np.minimum((k_count - index) * EPOCH_S / 3600, HOURS_CAP),
                                 index / max(k_count, 1)]))
    return np.hstack(cols)
