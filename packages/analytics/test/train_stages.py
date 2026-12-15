"""Fit the sleep stage models and write src/stagesModel.ts and test/fixtures/stages-parity.json.

Data and licences: see stage_data.py. Features: see stage_features.py.

Usage: python -I packages/analytics/test/train_stages.py <sleep-accel folder> <boas folder> <hmc folder> [--report <markdown file>]
       [--predictions <pickle file>] [--quick] [--home <bidsleep folder>]
Needs numpy and scipy. Not run in CI. --quick skips the nested evaluation and keeps the validation numbers of the current model file.
--home scores the fitted night model on the BIDSleep home nights, which it never sees in training.
"""
import json
import math
import os
import pickle
import random
import re
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from stage_data import EPOCH_S, load_bidsleep, load_boas, load_hmc, load_walch  # noqa: E402
from stage_features import epoch_series, feature_names, features, raw_features  # noqa: E402

ROOT = os.path.dirname(HERE)
CLASSES = ["wake", "light", "deep", "rem"]
TO3 = np.array([0, 1, 1, 2])
HIDDEN = 16
NETS = {False: 3, True: 1}
L2 = 1e-3
EPOCHS = 10
BATCH = 512
LEARNING_RATE = 2e-3
Z_CAP = 5.0
SOURCE_WEIGHT = {"walch": 2.0, "boas": 1.0, "hmc": 1.0}
MAX_THINNING = 0.1
TEMPER = 0.75
NIGHT_GRID = [((wake, 0.5, deep, 0.5), share) for wake in (0.375, 0.5, 0.625) for deep in (0.25, 0.375, 0.5) for share in (0.75, 1.0, 1.25)]
LIVE_GRID = [(wake, rest, rest, rest) for wake in (0.25, 0.5, 0.75) for rest in (0.25, 0.5)]
RATIO_PENALTY = 0.1
INNER_FOLDS = 5
OUTER_FOLDS = 8
PARTIAL_FIRST = 19
PARTIAL_STEP = 10
WEIGHT_UNIT = 1e-3
COEF_FORMAT = ".6g"


def thin(night, rng):
    """Drop a random 0 to 10 % of the beats of a night, about what the band misses."""
    keep = rng.random(len(night["rr"])) >= rng.uniform(0, MAX_THINNING)
    return night["beat_s"][keep], night["rr"][keep]


def prepare(night, rng):
    beat_s, rr = thin(night, rng)
    series = epoch_series(night["hr"], night["motion"])
    k_count = len(night["stage"])
    night["raw"] = {live: raw_features(series, beat_s, rr, live) for live in (False, True)}
    hr_ok = np.isfinite(series["hr"])
    night["scored"] = hr_ok & np.isfinite(series["motion"]) if night["has_motion"] else hr_ok
    night["keep"] = night["scored"] & (night["stage"] >= 0)
    night["x"] = {False: features(night["raw"][False], k_count, False).astype(np.float32)}
    cuts = list(range(PARTIAL_FIRST, k_count, PARTIAL_STEP))
    night["cuts"] = cuts
    live_rows = [features(night["raw"][True], k + 1, True, max(0, k + 1 - PARTIAL_STEP)) for k in cuts]
    night["live_index"] = np.concatenate([np.arange(max(0, k + 1 - PARTIAL_STEP), k + 1) for k in cuts])
    night["x"][True] = np.vstack(live_rows).astype(np.float32)
    if night["source"] == "walch":
        night["prefix"] = [features(night["raw"][True], k + 1, True).astype(np.float32) for k in cuts]


def block_starts(live):
    hr, motion, _ = feature_names(live)
    return len(hr), len(hr) + len(motion)


def without_beats(x, live):
    out = x.copy()
    out[:, block_starts(live)[1]:] = np.nan
    return out


def allowed_classes(night, stage):
    """One-hot labels; the light against deep split of BOAS is not used (its consensus marks very little deep sleep)."""
    labels = np.eye(4, dtype=np.float32)[stage]
    if night["source"] == "boas":
        labels[(stage == 1) | (stage == 2)] = (0, 1, 1, 0)
    return labels


def training_rows(nights, live):
    xs, labels, weights = [], [], []
    for night in nights:
        if live:
            index = night["live_index"]
            pick = night["keep"][index]
            x, stage = night["x"][True][pick], night["stage"][index][pick]
        else:
            x, stage = night["x"][False][night["keep"]], night["stage"][night["keep"]]
        label, weight = allowed_classes(night, stage), np.full(len(stage), SOURCE_WEIGHT[night["source"]], dtype=np.float32)
        variants = [x, without_beats(x, live)] if len(night["rr"]) and night["has_motion"] else [x]
        for variant in variants:
            xs.append(variant)
            labels.append(label)
            weights.append(weight)
    return np.vstack(xs), np.vstack(labels), np.concatenate(weights)


class Model:
    def __init__(self, live):
        self.live = live
        self.motion_at, self.beats_at = block_starts(live)

    def inputs(self, x):
        z = np.where(np.isfinite(x), np.clip((x - self.mean) / self.scale, -Z_CAP, Z_CAP), 0.0)
        masks = [np.isfinite(x[:, at]).astype(float) for at in (self.motion_at, self.beats_at)]
        return np.column_stack([z] + masks)

    def fit(self, nights, nets):
        x, labels, weights = training_rows(nights, self.live)
        self.mean, self.scale = np.nanmean(x, axis=0), np.nanstd(x, axis=0) + 1e-9
        z = self.inputs(x).astype(np.float32)
        self.nets = [train_net(z, labels, weights, seed) for seed in range(nets)]
        walch = [n for n in nights if n["source"] == "walch"]
        stages = np.concatenate([n["stage"][n["keep"]] for n in walch])
        self.prior = np.bincount(stages, minlength=4) / len(stages)
        transitions = np.ones((4, 4))
        for night in walch:
            a, b = night["stage"][:-1], night["stage"][1:]
            ok = (a >= 0) & (b >= 0)
            np.add.at(transitions, (a[ok], b[ok]), 1)
        self.transition = transitions / transitions.sum(axis=1, keepdims=True)
        return self

    def log_probabilities(self, x):
        z = self.inputs(x)
        total = 0.0
        for w1, b1, w2, b2 in self.nets:
            logits = np.maximum(z @ w1 + b1, 0) @ w2 + b2
            logits = logits - logits.max(axis=1, keepdims=True)
            total = total + logits - np.log(np.exp(logits).sum(axis=1, keepdims=True))
        return total / len(self.nets)


def train_net(z, labels, weights, seed):
    """One hidden ReLU layer, softmax, Adam with a cosine rate; the loss is -log of the summed probability of the allowed classes."""
    rng = np.random.RandomState(seed)
    n, d = z.shape
    params = [rng.randn(d, HIDDEN) * math.sqrt(2 / d), np.zeros(HIDDEN), rng.randn(HIDDEN, 4) * math.sqrt(1 / HIDDEN), np.zeros(4)]
    params = [p.astype(np.float32) for p in params]
    first, second = [np.zeros_like(p) for p in params], [np.zeros_like(p) for p in params]
    weights = weights / weights.mean()
    steps = EPOCHS * math.ceil(n / BATCH)
    t = 0
    for _ in range(EPOCHS):
        order = rng.permutation(n)
        for start in range(0, n, BATCH):
            pick = order[start:start + BATCH]
            x, y, w = z[pick], labels[pick], weights[pick][:, None]
            hidden = x @ params[0] + params[1]
            active = np.maximum(hidden, 0)
            logits = active @ params[2] + params[3]
            p = np.exp(logits - logits.max(axis=1, keepdims=True))
            p /= p.sum(axis=1, keepdims=True)
            q = p * y
            q /= q.sum(axis=1, keepdims=True) + 1e-9
            g = (p - q) * w / len(pick)
            back = (g @ params[2].T) * (hidden > 0)
            grads = [x.T @ back + L2 * params[0], back.sum(axis=0), active.T @ g + L2 * params[2], g.sum(axis=0)]
            t += 1
            rate = LEARNING_RATE * 0.5 * (1 + math.cos(math.pi * t / (steps + 1)))
            for i, grad in enumerate(grads):
                first[i] = 0.9 * first[i] + 0.1 * grad
                second[i] = 0.999 * second[i] + 0.001 * grad * grad
                params[i] = params[i] - rate * (first[i] / (1 - 0.9 ** t)) / (np.sqrt(second[i] / (1 - 0.999 ** t)) + 1e-8)
    return params


def emissions(log_p, scored, prior, power):
    e = TEMPER * (log_p - np.asarray(power) * np.log(prior))
    e = np.exp(e - e.max(axis=1, keepdims=True))
    e[~scored] = 1.0
    return e


def smooth(em, prior, transition):
    k_count = len(em)
    alpha, beta = np.zeros_like(em), np.ones_like(em)
    for k in range(k_count):
        a = (prior if k == 0 else alpha[k - 1] @ transition) * em[k]
        alpha[k] = a / a.sum()
    for k in range(k_count - 2, -1, -1):
        b = transition @ (em[k + 1] * beta[k + 1])
        beta[k] = b / b.sum()
    post = alpha * beta
    return post / post.sum(axis=1, keepdims=True)


def wake_by_count(post, scored, share):
    """Wake goes to the epochs most likely awake, as many as the night's expected wake epochs times share; the rest take
    their most likely sleep stage. The argmax alone calls almost no wake in nights with only short awakenings."""
    stage = post[:, 1:].argmax(axis=1) + 1
    index = np.flatnonzero(scored)
    count = int(math.floor(share * post[index, 0].sum() + 0.5))
    stage[index[np.argsort(-post[index, 0], kind="stable")[:count]]] = 0
    stage[~scored] = -1
    return stage


def decode(log_p, scored, model, choice):
    power, share = choice
    post = smooth(emissions(log_p, scored, model.prior, power), model.prior, model.transition)
    return wake_by_count(post, scored, share)


def last_of_prefixes(batch, lengths, prior, transition):
    """Forward filter over many prefixes at once; the filtered probabilities of each prefix's last epoch."""
    alpha = np.empty((len(lengths), 4))
    out = np.empty((len(lengths), 4))
    for k in range(batch.shape[1]):
        a = (np.tile(prior, (len(lengths), 1)) if k == 0 else alpha @ transition) * batch[:, k]
        alpha = a / a.sum(axis=1, keepdims=True)
        done = lengths == k + 1
        out[done] = alpha[done]
    return out


def live_log_probabilities(model, night):
    lengths = np.array([len(x) for x in night["prefix"]])
    log_p = np.zeros((len(lengths), lengths.max(), 4))
    scored = np.zeros((len(lengths), lengths.max()), bool)
    for i, x in enumerate(night["prefix"]):
        log_p[i, :len(x)] = model.log_probabilities(x)
        scored[i, :len(x)] = night["scored"][:len(x)]
    return log_p, scored, lengths


def decode_live(cached, model, power):
    log_p, scored, lengths = cached
    em = emissions(log_p.reshape(-1, 4), scored.reshape(-1), model.prior, power).reshape(log_p.shape)
    return last_of_prefixes(em, lengths, model.prior, model.transition).argmax(axis=1)


def confusion(truth, pred, classes=4):
    out = np.zeros((classes, classes), dtype=int)
    np.add.at(out, (truth, pred), 1)
    return out


def kappa(conf):
    n = conf.sum()
    agree, chance = np.trace(conf) / n, (conf.sum(axis=0) @ conf.sum(axis=1)) / (n * n)
    return (agree - chance) / (1 - chance) if chance < 1 else math.nan


def paired(truth, pred):
    ok = (truth >= 0) & (pred >= 0)
    return truth[ok], pred[ok]


def choice_score(pairs):
    conf = confusion(np.concatenate([t for t, _ in pairs]), np.concatenate([p for _, p in pairs]))
    ratios = conf.sum(axis=0) / conf.sum(axis=1)
    return kappa(conf) - RATIO_PENALTY * float(np.mean(np.abs(ratios - 1)))


def live_pair(night, pred):
    cuts = np.array(night["cuts"])
    ok = night["keep"][cuts]
    return night["stage"][cuts][ok], pred[ok]


def choose_powers(walch, rest, live_model=True):
    """Decoder powers from grouped cross-validation over the given sleep-accel people; BOAS and HMC only train."""
    night_parts, live_parts = [], []
    for fold in range(INNER_FOLDS):
        train = [n for i, n in enumerate(walch) if i % INNER_FOLDS != fold] + rest
        test = [n for i, n in enumerate(walch) if i % INNER_FOLDS == fold]
        model = Model(False).fit(train, 1)
        night_parts += [(n, model, model.log_probabilities(n["x"][False])) for n in test]
        if live_model:
            live = Model(True).fit(train, 1)
            live_parts += [(n, live, live_log_probabilities(live, n)) for n in test]
    night = max(NIGHT_GRID, key=lambda p: choice_score([paired(n["stage"], decode(lp, n["scored"], m, p)) for n, m, lp in night_parts]))
    if not live_model:
        return night, None
    live = max(LIVE_GRID, key=lambda p: choice_score([live_pair(n, decode_live(c, m, p)) for n, m, c in live_parts]))
    return night, live


def runs(values):
    edges = np.concatenate([[0], np.flatnonzero(np.diff(values)) + 1, [len(values)]])
    return [(values[a], a, b) for a, b in zip(edges[:-1], edges[1:])]


def plausibility(stage):
    stage = stage[stage >= 0]
    asleep, rem = np.sum(stage != 0), np.flatnonzero(stage == 3)
    share = len(rem) / max(asleep, 1)
    return {"REM bout over 60 min": max([b - a for v, a, b in runs(stage) if v == 3], default=0) > 120,
            "REM latency below 30 min": len(rem) > 0 and rem[0] < 60,
            "REM share outside 10 to 35 %": share < 0.10 or share > 0.35,
            "wake below 5 min": np.sum(stage == 0) < 10}


def subject_stats(pairs):
    k4 = np.array([kappa(confusion(t, p)) for t, p in pairs])
    return f"median {np.nanmedian(k4):.3f}, mean {np.nanmean(k4):.3f}, range {np.nanmin(k4):.3f} to {np.nanmax(k4):.3f}"


def block(title, pairs, names=CLASSES, mapping=None):
    if mapping is not None:
        pairs = [(mapping[t], mapping[p]) for t, p in pairs]
    n = len(names)
    conf = confusion(np.concatenate([t for t, _ in pairs]), np.concatenate([p for _, p in pairs]), n)
    lines = [f"### {title}", "", "| PSG \\ predicted | " + " | ".join(names) + " | recall |", "|" + "---|" * (n + 2)]
    for i, name in enumerate(names):
        lines.append(f"| {name} | " + " | ".join(str(v) for v in conf[i]) + f" | {conf[i, i] / max(conf[i].sum(), 1):.2f} |")
    lines.append("| precision | " + " | ".join(f"{conf[i, i] / max(conf[:, i].sum(), 1):.2f}" for i in range(n)) + " | |")
    lines.append("| predicted / PSG | " + " | ".join(f"{conf[:, i].sum() / max(conf[i].sum(), 1):.2f}" for i in range(n)) + " | |")
    k = np.array([kappa(confusion(t, p, n)) for t, p in pairs])
    accuracy = np.trace(conf) / conf.sum()
    lines += ["", f"{conf.sum()} epochs, accuracy {accuracy:.3f}, kappa {kappa(conf):.3f}; per night kappa median {np.nanmedian(k):.3f}, "
              f"mean {np.nanmean(k):.3f}, range {np.nanmin(k):.3f} to {np.nanmax(k):.3f}.", ""]
    return "\n".join(lines), accuracy, kappa(conf)


def night_errors(pairs, classes=((3, "REM"), (2, "deep"), (0, "wake"))):
    out = []
    for c, name in classes:
        error = np.array([(np.sum(p == c) - np.sum(t == c)) / 2 for t, p in pairs])
        out.append(f"{name} {error.mean():+.1f} (SD {error.std(ddof=1):.1f})")
    return "Nightly minutes, model minus PSG: " + ", ".join(out) + ".\n"


def plausibility_lines(columns):
    """columns: name -> list of stage arrays."""
    tables = {name: [plausibility(s) for s in nights] for name, nights in columns.items()}
    keys = list(next(iter(tables.values()))[0])
    lines = ["| Share of nights | " + " | ".join(tables) + " |", "|" + "---|" * (len(tables) + 1)]
    for key in keys:
        lines.append(f"| {key} | " + " | ".join(f"{np.mean([r[key] for r in rows]):.2f}" for rows in tables.values()) + " |")
    return "\n".join(lines) + "\n"


def evaluate(walch, boas, hmc):
    rest = boas + hmc
    result = {"night": {}, "live": {}, "powers": {}}
    for i, test in enumerate(walch):
        train = [n for n in walch if n is not test]
        night_power, live_power = choose_powers(train, rest)
        model, live = Model(False).fit(train + rest, NETS[False]), Model(True).fit(train + rest, NETS[True])
        result["night"][test["id"]] = decode(model.log_probabilities(test["x"][False]), test["scored"], model, night_power)
        result["live"][test["id"]] = decode_live(live_log_probabilities(live, test), live, live_power)
        result["powers"][test["id"]] = (night_power, live_power)
        pair = paired(test["stage"], result["night"][test["id"]])
        print(f"LOSO {i + 1}/{len(walch)} {test['id']}: kappa {kappa(confusion(*pair)):.3f} powers {night_power} {live_power}", file=sys.stderr, flush=True)
    power = choose_powers(walch, rest, live_model=False)[0]
    people = {"boas": sorted({n["person"] for n in boas}), "hmc": sorted({n["person"] for n in hmc})}
    for ids in people.values():
        random.Random(0).shuffle(ids)
    fold = {p: i % OUTER_FOLDS for ids in people.values() for i, p in enumerate(ids)}
    result["beats"], result["no_beats"] = {}, {}
    for f in range(OUTER_FOLDS):
        model = Model(False).fit(walch + [n for n in rest if fold[n["person"]] != f], NETS[False])
        for night in rest:
            if fold[night["person"]] != f or not (night["has_motion"] or night["source"] == "hmc"):
                continue
            result["beats"][night["id"]] = decode(model.log_probabilities(night["x"][False]), night["scored"], model, power)
            if night["has_motion"]:
                result["no_beats"][night["id"]] = decode(model.log_probabilities(without_beats(night["x"][False], False)), night["scored"], model, power)
        print(f"grouped fold {f + 1}/{OUTER_FOLDS}", file=sys.stderr, flush=True)
    return result


def report(walch, boas, hmc, result):
    names3 = ["wake", "nrem", "rem"]
    night = [paired(n["stage"], result["night"][n["id"]]) for n in walch]
    text, accuracy, k4 = block("sleep-accel, finished night, heart rate and motion, nested leave one person out", night)
    text3, accuracy3, k3 = block("sleep-accel, finished night, wake / NREM / REM", night, names3, TO3)
    live = [live_pair(n, result["live"][n["id"]]) for n in walch]
    text_live, accuracy_live, k_live = block(f"sleep-accel, night in progress, last epoch, cut every {PARTIAL_STEP // 2} min", live)
    parts = [text, night_errors(night), plausibility_lines({"PSG": [t for t, _ in night], "model": [p for _, p in night]}),
             text3, text_live]
    moving = [n for n in boas if n["has_motion"]]
    with_beats = [paired(n["stage"], result["beats"][n["id"]]) for n in moving]
    without = [paired(n["stage"], result["no_beats"][n["id"]]) for n in moving]
    persons = len({n["person"] for n in moving})
    text_b, _, k3_b = block(f"BOAS, beats, heart rate and head motion, wake / NREM / REM, grouped by person ({len(moving)} nights, {persons} people)", with_beats, names3, TO3)
    text_n, _, k3_n = block("BOAS, the same nights without the beats", without, names3, TO3)
    text_h, _, k4_h = block(f"HMC, ECG beats and heart rate, no motion, grouped by person ({len(hmc)} people)", [paired(n["stage"], result["beats"][n["id"]]) for n in hmc])
    parts += [text_b, night_errors(with_beats, ((3, "REM"), (0, "wake"))), plausibility_lines({"PSG": [t for t, _ in with_beats], "with beats": [p for _, p in with_beats],
                                                                    "without beats": [p for _, p in without]}), text_n, text_h]
    validation = {"subjects": len(walch), "epochs": int(sum(len(t) for t, _ in night)), "accuracy": accuracy, "kappa": k4,
                  "threeClassAccuracy": accuracy3, "threeClassKappa": k3, "inProgressAccuracy": accuracy_live, "inProgressKappa": k_live,
                  "beatNights": len(moving), "beatPeople": persons, "beatThreeClassKappa": k3_b, "noBeatThreeClassKappa": k3_n}
    return "\n".join(parts), validation


def current_validation():
    with open(os.path.join(ROOT, "src", "stagesModel.ts"), "r", encoding="utf-8") as f:
        found = re.search(r"validation: \{(.*?)\}", f.read(), re.S)
    return {k: float(v) if "." in v else int(v) for k, v in re.findall(r"(\w+): ([\d.]+)", found.group(1))}


def rounded(model):
    model.mean = np.array([float(f"{v:{COEF_FORMAT}}") for v in model.mean])
    model.scale = np.array([float(f"{v:{COEF_FORMAT}}") for v in model.scale])
    model.prior = np.array([float(f"{v:{COEF_FORMAT}}") for v in model.prior])
    model.transition = np.array([[float(f"{v:{COEF_FORMAT}}") for v in row] for row in model.transition])
    model.units = [[np.round(p / WEIGHT_UNIT).astype(int) for p in net] for net in model.nets]
    model.nets = [[p * WEIGHT_UNIT for p in net] for net in model.units]
    return model


def model_ts(models, powers, validation):
    def row(values):
        return "[" + ", ".join(f"{float(v):{COEF_FORMAT}}" for v in values) + "]"

    def units(values):
        return "[" + ",".join(str(int(v)) for v in values) + "]"

    out = ["// Generated by packages/analytics/test/train_stages.py from sleep-accel (ODC-BY 1.0), BOAS (CC0) and HMC Sleep Staging (CC-BY 4.0). Do not edit.",
           "export const STAGE_MODEL = {", f"  classes: {json.dumps(CLASSES)},", f"  weightUnit: {WEIGHT_UNIT:g},", f"  inputCap: {Z_CAP:g},", f"  temper: {TEMPER:g},",
           f"  wakeShare: {powers[False][1]:g},", f"  prior: {row(models[False].prior)},", "  transition: ["]
    out += [f"    {row(r)}," for r in models[False].transition] + ["  ],"]
    for name, live in (("night", False), ("live", True)):
        m = models[live]
        hr, motion, beats = feature_names(live)
        out += [f"  {name}: {{", f"    features: {json.dumps(hr + motion + beats)},", f"    beatsFrom: {len(hr) + len(motion)},", f"    priorPower: {row(powers[live][0] if not live else powers[live])},",
                f"    mean: {row(m.mean)},", f"    scale: {row(m.scale)},", "    nets: ["]
        for w1, b1, w2, b2 in m.units:
            out += ["      {", "        hidden: ["] + [f"          {units(c)}," for c in w1.T] + ["        ],", f"        hiddenBias: {units(b1)},", "        output: ["]
            out += [f"          {units(c)}," for c in w2.T] + ["        ],", f"        outputBias: {units(b2)},", "      },"]
        out += ["    ],", "  },"]
    out.append("  validation: {")
    for key, value in validation.items():
        out.append(f"    {key}: {value if isinstance(value, int) else format(value, '.3f')},")
    out += ["  },", "} as const;", ""]
    return "\n".join(out)


def fixture_night(rng):
    plan = [(0, 6), (1, 30), (2, 50), (1, 40), (3, 20), (1, 60), (2, 30), (0, 4), (1, 70), (3, 40), (1, 50), (3, 50), (0, 8), (1, 40), (3, 30)]
    hr_base, hr_sd = {0: 66, 1: 56, 2: 51, 3: 61}, {0: 4, 1: 2, 2: 1, 3: 5}
    mot_base = {0: 0.06, 1: 0.008, 2: 0.005, 3: 0.006}
    breath, sway = {0: 0.3, 1: 0.24, 2: 0.22, 3: 0.28}, {0: 20, 1: 35, 2: 50, 3: 15}
    hr, mot, rr = [], [], []
    clock, second = 0.0, 0
    for stage, epochs in plan:
        for _ in range(epochs * EPOCH_S):
            hr.append(None if rng.random() < 0.03 else round(hr_base[stage] + rng.gauss(0, hr_sd[stage])))
            moving = rng.random() < (0.3 if stage == 0 else 0.02)
            mot.append(None if rng.random() < 0.01 else round(mot_base[stage] * (8 if moving else 1) * (0.5 + rng.random()), 4))
            beats = []
            while clock < second + 1:
                value = round(60000 / hr_base[stage] + sway[stage] * math.sin(2 * math.pi * breath[stage] * clock) + rng.gauss(0, 12 if stage in (0, 3) else 5))
                clock += value / 1000
                if rng.random() >= 0.05 and clock < second + 1:
                    beats.append(value)
                elif clock >= second + 1 and rng.random() >= 0.05:
                    rr.append((int(clock), value))
            rr += [(second, v) for v in beats]
            second += 1
    for s in range(3000, 3400):
        hr[s] = None
        mot[s] = None
    total = len(hr)
    rr = sorted([(s, v) for s, v in rr if s < total and not 9000 <= s < 9600], key=lambda pair: pair[0])
    return hr, mot, rr


def to_array(values):
    return np.array([math.nan if v is None else float(v) for v in values])


def rows_json(x):
    return [[None if not math.isfinite(v) else round(float(v), 8) for v in row] for row in x]


def fixture(models, powers):
    hr, mot, rr = fixture_night(random.Random(20261201))
    second, value = np.array([s for s, _ in rr]), np.array([float(v) for _, v in rr])
    series = epoch_series(to_array(hr), to_array(mot))
    k_count = len(series["hr"])
    scored = np.isfinite(series["hr"]) & np.isfinite(series["motion"])
    raw = raw_features(series, second, value, False)
    x = features(raw, k_count, False)
    bare = features(raw_features(series, second[:0], value[:0], False), k_count, False)
    night = models[False]
    power, share = powers[False]
    post = smooth(emissions(night.log_probabilities(x), scored, night.prior, power), night.prior, night.transition)
    post_bare = smooth(emissions(night.log_probabilities(bare), scored, night.prior, power), night.prior, night.transition)
    cut = 400
    early = second < cut * EPOCH_S
    part = epoch_series(to_array(hr)[:cut * EPOCH_S], to_array(mot)[:cut * EPOCH_S])
    live_x = features(raw_features(part, second[early], value[early], True), cut, True)
    live = models[True]
    em = emissions(live.log_probabilities(live_x), scored[:cut], live.prior, powers[True])
    last = last_of_prefixes(em[None], np.array([cut]), live.prior, live.transition)[0]
    labels = wake_by_count(post, scored, share)
    awake = np.sort(post[scored, 0])[::-1]
    count = int(np.sum(labels == 0))
    assert awake[count - 1] - awake[count] > 1e-6, "the fixture's wake cut-off is too close to call"
    stages = [CLASSES[int(i)] if i >= 0 else None for i in labels]
    sampled = list(range(0, k_count, 8))
    return {"hr": hr, "motion": mot, "beats": [[int(s), int(v)] for s, v in rr], "featureEpochs": sampled, "features": rows_json(x[sampled]),
            "posterior": [[round(float(v), 8) for v in row] for row in post], "stages": stages,
            "posteriorWithoutBeats": [[round(float(v), 8) for v in row] for row in post_bare[sampled]],
            "partialCutEpochs": cut, "partialFeatures": rows_json(live_x[-8:]), "partialLast": [round(float(v), 8) for v in last]}


def home_check(folder, model, choice):
    pairs, people = [], {}
    for night in load_bidsleep(folder):
        series = epoch_series(night["hr"], night["motion"])
        scored = np.isfinite(series["hr"]) & np.isfinite(series["motion"])
        x = features(raw_features(series, np.zeros(0), np.zeros(0), False), len(night["stage"]), False).astype(np.float32)
        pair = paired(night["stage"], decode(model.log_probabilities(x), scored, model, choice))
        pairs.append(pair)
        people.setdefault(night["person"], []).append(pair)
    truth, pred = np.concatenate([t for t, _ in pairs]), np.concatenate([p for _, p in pairs])
    conf = confusion(truth, pred)
    per_person = [kappa(confusion(np.concatenate([t for t, _ in v]), np.concatenate([p for _, p in v]))) for v in people.values()]
    print(f"BIDSleep at home: {len(pairs)} nights of {len(people)} people, {conf.sum()} epochs, agree {np.trace(conf) / conf.sum():.1%}, "
          f"kappa {kappa(conf):.2f}, per person median {np.median(per_person):.2f} ({min(per_person):.2f} to {max(per_person):.2f})")
    for c in (2, 3, 0):
        minutes = np.array([[np.sum(t == c), np.sum(p == c)] for t, p in pairs]) / 2
        print(f"  {CLASSES[c]}: {minutes[:, 1].mean():.0f} minutes a night, headband {minutes[:, 0].mean():.0f}")


def main():
    option = {name: sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None for name in ("--report", "--predictions", "--home")}
    walch, boas, hmc = load_walch(sys.argv[1]), load_boas(sys.argv[2]), load_hmc(sys.argv[3])
    rng = np.random.default_rng(20261201)
    for night in walch + boas + hmc:
        prepare(night, rng)
    print(f"{len(walch)} sleep-accel, {len(boas)} BOAS ({sum(n['has_motion'] for n in boas)} with motion), {len(hmc)} HMC nights", file=sys.stderr, flush=True)
    if "--quick" in sys.argv:
        validation = current_validation()
    else:
        result = evaluate(walch, boas, hmc)
        result["truth"] = {n["id"]: n["stage"] for n in walch + boas + hmc}
        result["live_truth"] = {n["id"]: live_pair(n, result["live"][n["id"]]) for n in walch}
        if option["--predictions"]:
            with open(option["--predictions"], "wb") as f:
                pickle.dump(result, f)
        text, validation = report(walch, boas, hmc, result)
        print(text)
        if option["--report"]:
            with open(option["--report"], "w", encoding="utf-8") as f:
                f.write(text + "\n")
    night_power, live_power = choose_powers(walch, boas + hmc)
    powers = {False: night_power, True: live_power}
    models = {live: rounded(Model(live).fit(walch + boas + hmc, NETS[live])) for live in (False, True)}
    with open(os.path.join(ROOT, "src", "stagesModel.ts"), "w", encoding="utf-8", newline="\n") as f:
        f.write(model_ts(models, powers, validation))
    with open(os.path.join(HERE, "fixtures", "stages-parity.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture(models, powers), f, separators=(",", ":"))
        f.write("\n")
    if option["--home"]:
        home_check(option["--home"], models[False], powers[False])


if __name__ == "__main__":
    main()
