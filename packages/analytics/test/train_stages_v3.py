"""Fit the alternative finished-night stage model (stages.nn-ctx-hmm30s@3) and write src/stagesModelV3.ts and
test/fixtures/stages-v3-parity.json.

Data and licences: see stage_data.py. Inputs: see stage_features_v3.py. Not run in CI. Needs numpy and scipy.

Usage: python -I packages/analytics/test/train_stages_v3.py <sleep-accel> <boas> <hmc> <bidsleep> [--evaluate] [--workers N]
--evaluate first scores the recipe: leave one sleep-accel person out (lab) and BIDSleep people held out in six folds (home).

Recipe: one network of 48 hidden units (three averaged) on the inputs, trained on sleep-accel, BOAS, HMC and BIDSleep; BIDSleep gets
its own output bias (dropped from the model), so the headband's scoring habit stays out of it, and its labels count as 15 % uncertain.
Nights with motion but no beats are also shown once without motion (a fifth of their weight). A second network of 24 hidden units
reads the first network's log-probabilities over the 20 minutes around each epoch; it is trained on log-probabilities from people
the first network did not see (four folds). The hidden Markov smoothing and the awake rule are those of the standard model, with
class shares and transitions from sleep-accel and the decoder settings fixed beforehand on held-out HMC and BOAS people.
"""
import json
import math
import os
import pickle
import random
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import stage_features_v3 as V  # noqa: E402
import train_stages as T  # noqa: E402
from stage_data import EPOCH_S, load_bidsleep, load_boas, load_hmc, load_walch  # noqa: E402
from stage_features import epoch_series, features, raw_features  # noqa: E402

ROOT = os.path.dirname(HERE)
MODEL_ID = "stages.nn-ctx-hmm30s@3"
SOURCES = {"walch": 0, "boas": 1, "hmc": 2, "bid": 3}
WEIGHT = {"walch": 2.0, "boas": 1.0, "hmc": 1.0, "bid": 1.0}
FIRST = {"hidden": 48, "epochs": 15, "l2": 1e-3}
SECOND = {"hidden": 24, "epochs": 10, "l2": 3e-3}
NETS = 3
INNER_FOLDS = 4
HOME_FOLDS = 6
HEADBAND_NOISE = 0.15
NO_MOTION_SHARE = 0.2
CHOICE = ((0.5, 0.5, 0.375, 0.5), 1.0)
DATA = None


def prepare(night, rng):
    beat_s, rr = T.thin(night, rng)
    series = epoch_series(night["hr"], night["motion"])
    k_count = len(night["stage"])
    base = features(raw_features(series, beat_s, rr, False), k_count, False)
    before, after = V.new_inputs(night["hr"], night["motion"], base)
    night["x"] = V.assemble(base, before, after).astype(np.float32)
    hr_ok = np.isfinite(series["hr"][:k_count])
    night["scored"] = hr_ok & np.isfinite(series["motion"][:k_count]) if night["has_motion"] else hr_ok
    night["keep"] = night["scored"] & (night["stage"] >= 0)
    for key in ("hr", "motion", "beat_s"):
        night.pop(key, None)
    night["has_beats"] = len(night.pop("rr")) > 0
    return night


def layout():
    before, after = V.names()
    hr_count = len(T.feature_names(False)[0])
    motion = [i for i, n in enumerate(before) if i >= hr_count and (i < len(T.feature_names(False)[0]) + len(T.feature_names(False)[1]) or n in V.MOTION_NAMES)]
    return hr_count, len(before), motion


def without_beats(x):
    out = x.copy()
    out[:, layout()[1]:] = np.nan
    return out


def without_motion(x):
    out = x.copy()
    out[:, layout()[2]] = np.nan
    return out


def labels_of(night, stage):
    label = T.allowed_classes(night, stage)
    return label * (1 - HEADBAND_NOISE) + HEADBAND_NOISE / 4 if night["source"] == "bid" else label


def first_rows(nights):
    xs, labels, weights, src = [], [], [], []
    for n in nights:
        x, stage = n["x"][n["keep"]], n["stage"][n["keep"]]
        if n["has_beats"] and n["has_motion"]:
            variants = [(x, 1.0), (without_beats(x), 1.0)]
        elif n["has_motion"]:
            variants = [(x, 1 - NO_MOTION_SHARE), (without_motion(x), NO_MOTION_SHARE)]
        else:
            variants = [(x, 1.0)]
        for v, share in variants:
            xs.append(v)
            labels.append(labels_of(n, stage))
            weights.append(np.full(len(stage), WEIGHT[n["source"]] * share, dtype=np.float32))
            src.append(np.full(len(stage), SOURCES[n["source"]]))
    return np.vstack(xs), np.vstack(labels), np.concatenate(weights), np.concatenate(src)


def train_net(z, labels, weights, src, seed, setup):
    """One hidden ReLU layer and a softmax, Adam with a cosine rate, in float32. Every source but BIDSleep shares the output bias;
    BIDSleep's own bias is learned alongside and dropped."""
    rng = np.random.RandomState(seed)
    n, d = z.shape
    h = setup["hidden"]
    params = [(rng.randn(d, h) * math.sqrt(2.0 / d)).astype(np.float32), np.zeros(h, np.float32),
              (rng.randn(h, 4) * math.sqrt(1.0 / h)).astype(np.float32), np.zeros(4, np.float32), np.zeros((len(SOURCES), 4), np.float32)]
    first, second = [np.zeros_like(p) for p in params], [np.zeros_like(p) for p in params]
    weights = (weights / weights.mean()).astype(np.float32)
    l2 = np.float32(setup["l2"])
    steps = setup["epochs"] * math.ceil(n / T.BATCH)
    t = 0
    for _ in range(setup["epochs"]):
        order = rng.permutation(n)
        for start in range(0, n, T.BATCH):
            pick = order[start:start + T.BATCH]
            x, y, w, s = z[pick], labels[pick], weights[pick][:, None], src[pick]
            hidden = x @ params[0] + params[1]
            active = np.maximum(hidden, np.float32(0.0))
            logits = active @ params[2] + params[3] + params[4][s]
            logits = logits - logits.max(axis=1, keepdims=True)
            p = np.exp(logits)
            p /= p.sum(axis=1, keepdims=True)
            q = p * y
            q /= q.sum(axis=1, keepdims=True) + np.float32(1e-9)
            g = (p - q) * w * (np.float32(1.0) / len(pick))
            back = (g @ params[2].T) * (hidden > 0)
            own = np.zeros_like(params[4])
            np.add.at(own, s, g)
            own[[SOURCES["walch"], SOURCES["boas"], SOURCES["hmc"]]] = 0.0
            grads = [x.T @ back + l2 * params[0], back.sum(axis=0), active.T @ g + l2 * params[2], g.sum(axis=0), own]
            t += 1
            rate = np.float32(T.LEARNING_RATE * 0.5 * (1.0 + math.cos(math.pi * t / (steps + 1))))
            fix1, fix2 = np.float32(1.0 / (1.0 - 0.9 ** t)), np.float32(1.0 / (1.0 - 0.999 ** t))
            for i, grad in enumerate(grads):
                grad = grad.astype(np.float32, copy=False)
                first[i] = np.float32(0.9) * first[i] + np.float32(0.1) * grad
                second[i] = np.float32(0.999) * second[i] + np.float32(0.001) * (grad * grad)
                params[i] = params[i] - rate * (first[i] * fix1) / (np.sqrt(second[i] * fix2) + np.float32(1e-8))
    return [p.astype(np.float64) for p in params[:4]]


def fit_first(nights, nets):
    model = T.Model(False)
    model.beats_at = layout()[1]
    x, labels, weights, src = first_rows(nights)
    model.mean, model.scale = np.nanmean(x, axis=0), np.nanstd(x, axis=0) + 1e-9
    z = model.inputs(x).astype(np.float32)
    model.nets = [train_net(z, labels, weights, src, seed, FIRST) for seed in range(nets)]
    walch = [n for n in nights if n["source"] == "walch"]
    stages = np.concatenate([n["stage"][n["keep"]] for n in walch])
    model.prior = np.bincount(stages, minlength=4) / len(stages)
    transitions = np.ones((4, 4))
    for n in walch:
        a, b = n["stage"][:-1], n["stage"][1:]
        ok = (a >= 0) & (b >= 0)
        np.add.at(transitions, (a[ok], b[ok]), 1)
    model.transition = transitions / transitions.sum(axis=1, keepdims=True)
    return model


def standardise(x, mean, scale):
    return np.where(np.isfinite(x), np.clip((x - mean) / scale, -T.Z_CAP, T.Z_CAP), 0.0)


def average_log_softmax(z, nets):
    total = 0.0
    for w1, b1, w2, b2 in nets:
        logits = np.maximum(z @ w1 + b1, 0.0) @ w2 + b2
        logits = logits - logits.max(axis=1, keepdims=True)
        total = total + logits - np.log(np.exp(logits).sum(axis=1, keepdims=True))
    return total / len(nets)


def fit(nights):
    """Both networks. The second network learns from log-probabilities of people the first network did not see."""
    fold = {}
    for source in SOURCES:
        people = sorted({n["person"] for n in nights if n["source"] == source})
        random.Random(42).shuffle(people)
        fold.update({p: i % INNER_FOLDS for i, p in enumerate(people)})
    unseen, unseen_bare = {}, {}
    for f in range(INNER_FOLDS):
        model = fit_first([n for n in nights if fold[n["person"]] != f], 1)
        for n in nights:
            if fold[n["person"]] == f:
                unseen[n["id"]] = model.log_probabilities(n["x"])
                if n["has_beats"] and n["has_motion"]:
                    unseen_bare[n["id"]] = model.log_probabilities(without_beats(n["x"]))
    xs, labels, weights, src = [], [], [], []
    for n in nights:
        stage = n["stage"][n["keep"]]
        for log_p in [unseen[n["id"]]] + ([unseen_bare[n["id"]]] if n["id"] in unseen_bare else []):
            xs.append(V.second_inputs(log_p, n["scored"])[n["keep"]])
            labels.append(labels_of(n, stage))
            weights.append(np.full(len(stage), WEIGHT[n["source"]], dtype=np.float32))
            src.append(np.full(len(stage), SOURCES[n["source"]]))
    x2 = np.vstack(xs)
    model = fit_first(nights, NETS)
    model.second_mean, model.second_scale = np.nanmean(x2, axis=0), np.nanstd(x2, axis=0) + 1e-9
    z2 = standardise(x2, model.second_mean, model.second_scale).astype(np.float32)
    labels, weights, src = np.vstack(labels), np.concatenate(weights), np.concatenate(src)
    model.second = [train_net(z2, labels, weights, src, seed, SECOND) for seed in range(NETS)]
    return model


def log_probabilities(model, x, scored):
    first = model.log_probabilities(x)
    return average_log_softmax(standardise(V.second_inputs(first, scored), model.second_mean, model.second_scale), model.second)


def stages_of(model, x, scored):
    return T.decode(log_probabilities(model, x, scored), scored, model, CHOICE)


def init_worker(path):
    global DATA
    with open(path, "rb") as f:
        DATA = pickle.load(f)


def lab_job(i):
    walch = [n for n in DATA if n["source"] == "walch"]
    test = walch[i]
    model = fit([n for n in DATA if n is not test])
    return "lab", [(test["id"], T.paired(test["stage"], stages_of(model, test["x"], test["scored"])))]


def home_folds():
    people = sorted({n["person"] for n in DATA if n["source"] == "bid"})
    random.Random(0).shuffle(people)
    return {p: i % HOME_FOLDS for i, p in enumerate(people)}


def home_job(f):
    fold = home_folds()
    model = fit([n for n in DATA if n["source"] != "bid" or fold[n["person"]] != f])
    return "home", [(n["id"], T.paired(n["stage"], stages_of(model, n["x"], n["scored"]))) for n in DATA if n["source"] == "bid" and fold[n["person"]] == f]


def run(job):
    return lab_job(job[1]) if job[0] == "lab" else home_job(job[1])


def evaluate(nights, workers):
    from multiprocessing import Pool
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "nights.pkl")
        with open(path, "wb") as f:
            pickle.dump(nights, f)
        jobs = [("lab", i) for i in range(sum(n["source"] == "walch" for n in nights))] + [("home", f) for f in range(HOME_FOLDS)]
        found = {"lab": {}, "home": {}}
        with Pool(workers, init_worker, (path,)) as pool:
            for kind, pairs in pool.imap_unordered(run, jobs):
                found[kind].update(pairs)
                print(f"{kind} {len(found[kind])} nights done", file=sys.stderr, flush=True)
    result = {}
    for kind, title in (("lab", "sleep-accel, leave one person out"), ("home", "BIDSleep, people held out in six folds")):
        pairs = [found[kind][i] for i in sorted(found[kind])]
        text, accuracy, k4 = T.block(title, pairs)
        print(text)
        print(T.night_errors(pairs))
        print(T.plausibility_lines({"reference": [t for t, _ in pairs], "model": [p for _, p in pairs]}))
        _, accuracy3, k3 = T.block(title, pairs, ["wake", "nrem", "rem"], T.TO3)
        result[kind] = {"nights": len(pairs), "epochs": int(sum(len(t) for t, _ in pairs)), "accuracy": accuracy, "kappa": k4, "threeClassKappa": k3}
    path = os.path.join(tempfile.gettempdir(), "stages-v3-evaluation.pkl")
    with open(path, "wb") as f:
        pickle.dump(found, f)
    print(f"per-night pairs: {path}", file=sys.stderr)
    return result


def rounded(model):
    def sig(values):
        return np.array([float(f"{v:{T.COEF_FORMAT}}") for v in np.ravel(values)]).reshape(np.shape(values))

    model.mean, model.scale, model.prior, model.transition = sig(model.mean), sig(model.scale), sig(model.prior), sig(model.transition)
    model.second_mean, model.second_scale = sig(model.second_mean), sig(model.second_scale)
    for name in ("nets", "second"):
        units = [[np.round(p / T.WEIGHT_UNIT).astype(int) for p in net] for net in getattr(model, name)]
        setattr(model, name + "_units", units)
        setattr(model, name, [[p * T.WEIGHT_UNIT for p in net] for net in units])
    return model


def model_ts(model, validation):
    def row(values):
        return "[" + ", ".join(f"{float(v):{T.COEF_FORMAT}}" for v in values) + "]"

    def units(values):
        return "[" + ",".join(str(int(v)) for v in values) + "]"

    def nets(all_units, indent):
        out = [f"{indent}nets: ["]
        for w1, b1, w2, b2 in all_units:
            out += [f"{indent}  {{", f"{indent}    hidden: ["] + [f"{indent}      {units(c)}," for c in w1.T] + [f"{indent}    ],",
                                                                    f"{indent}    hiddenBias: {units(b1)},", f"{indent}    output: ["]
            out += [f"{indent}      {units(c)}," for c in w2.T] + [f"{indent}    ],", f"{indent}    outputBias: {units(b2)},", f"{indent}  }},"]
        return out + [f"{indent}],"]

    before, after = V.names()
    hr_count, beats_from, motion = layout()
    out = ["// Generated by packages/analytics/test/train_stages_v3.py from sleep-accel (ODC-BY 1.0), BOAS (CC0), HMC Sleep Staging (CC-BY 4.0)",
           "// and BIDSleep (ODC-BY 1.0). Do not edit.",
           "export const STAGE_MODEL_V3 = {", f"  id: {json.dumps(MODEL_ID)},", f"  classes: {json.dumps(T.CLASSES)},", f"  weightUnit: {T.WEIGHT_UNIT:g},",
           f"  inputCap: {T.Z_CAP:g},", f"  temper: {T.TEMPER:g},", f"  wakeShare: {CHOICE[1]:g},", f"  priorPower: {row(CHOICE[0])},",
           f"  prior: {row(model.prior)},", "  transition: ["]
    out += [f"    {row(r)}," for r in model.transition] + ["  ],"]
    out += ["  first: {", f"    features: {json.dumps(before + after)},", f"    motionFrom: {hr_count},", f"    beatsFrom: {beats_from},",
            f"    mean: {row(model.mean)},", f"    scale: {row(model.scale)},"] + nets(model.nets_units, "    ") + ["  },"]
    out += ["  second: {", f"    bands: {json.dumps(V.SECOND_BANDS)},", f"    mean: {row(model.second_mean)},", f"    scale: {row(model.second_scale)},"]
    out += nets(model.second_units, "    ") + ["  },", "  context: {", f"    bands: {json.dumps(V.CTX_BANDS)},", f"    signals: {json.dumps(V.CTX_SIGNALS + ['m_med_0'])},",
                                                f"    beatBands: {json.dumps(V.BEAT_CTX_BANDS)},", f"    beatSignals: {json.dumps(V.BEAT_CTX_SIGNALS)},", "  },"]
    out.append("  validation: {")
    for kind, values in validation.items():
        out.append(f"    {kind}: {{ " + ", ".join(f"{k}: {v if isinstance(v, int) else format(v, '.3f')}" for k, v in values.items()) + " },")
    out += ["  },", "} as const;", ""]
    return "\n".join(out)


def fixture(model):
    hr, mot, rr = T.fixture_night(random.Random(20261201))
    second, value = np.array([s for s, _ in rr]), np.array([float(v) for _, v in rr])
    hr_a, mot_a = T.to_array(hr), T.to_array(mot)
    series = epoch_series(hr_a, mot_a)
    k_count = len(series["hr"])
    scored = np.isfinite(series["hr"]) & np.isfinite(series["motion"])
    out = {"hr": hr, "motion": mot, "beats": [[int(s), int(v)] for s, v in rr]}
    sampled = list(range(0, k_count, 8))
    for label, beats in (("", (second, value)), ("WithoutBeats", (second[:0], value[:0]))):
        base = features(raw_features(series, beats[0], beats[1], False), k_count, False)
        x = V.assemble(base, *V.new_inputs(hr_a, mot_a, base))
        first = model.log_probabilities(x)
        x2 = V.second_inputs(first, scored)
        log_p = average_log_softmax(standardise(x2, model.second_mean, model.second_scale), model.second)
        post = T.smooth(T.emissions(log_p, scored, model.prior, CHOICE[0]), model.prior, model.transition)
        labels = T.wake_by_count(post, scored, CHOICE[1])
        awake = np.sort(post[scored, 0])[::-1]
        count = int(np.sum(labels == 0))
        assert awake[count - 1] - awake[count] > 1e-6, "the fixture's wake cut-off is too close to call"
        out.update({f"features{label}": T.rows_json(x[sampled]), f"firstLogP{label}": T.rows_json(first[sampled]),
                    f"secondFeatures{label}": T.rows_json(x2[sampled]), f"posterior{label}": [[round(float(v), 8) for v in r] for r in post],
                    f"stages{label}": [T.CLASSES[int(i)] if i >= 0 else None for i in labels]})
    out["featureEpochs"] = sampled
    return out


def main():
    workers = int(sys.argv[sys.argv.index("--workers") + 1]) if "--workers" in sys.argv else max(1, (os.cpu_count() or 2) - 2)
    nights = load_walch(sys.argv[1]) + load_boas(sys.argv[2]) + load_hmc(sys.argv[3]) + load_bidsleep(sys.argv[4])
    rng = np.random.default_rng(20261201)
    nights = [prepare(n, rng) for n in nights]
    count = {s: sum(n["source"] == s for n in nights) for s in SOURCES}
    print(f"nights: {count}", file=sys.stderr, flush=True)
    validation = evaluate(nights, workers) if "--evaluate" in sys.argv else current_validation()
    model = rounded(fit(nights))
    with open(os.path.join(ROOT, "src", "stagesModelV3.ts"), "w", encoding="utf-8", newline="\n") as f:
        f.write(model_ts(model, validation))
    with open(os.path.join(HERE, "fixtures", "stages-v3-parity.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture(model), f, separators=(",", ":"))
        f.write("\n")


def current_validation():
    path = os.path.join(ROOT, "src", "stagesModelV3.ts")
    if not os.path.exists(path):
        return {}
    import re
    with open(path, "r", encoding="utf-8") as f:
        found = re.search(r"validation: \{(.*?)\n  \},", f.read(), re.S)
    out = {}
    for kind, body in re.findall(r"(\w+): \{ (.*?) \}", found.group(1)):
        out[kind] = {k: float(v) if "." in v else int(v) for k, v in re.findall(r"(\w+): ([\d.]+)", body)}
    return out


if __name__ == "__main__":
    main()
