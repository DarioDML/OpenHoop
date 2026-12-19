"""Heart rate per activity: Galaxy Watch 5 and Empatica E4 against a Polar H10 chest strap.

Data: GalaxyPPG, CC BY 4.0, https://zenodo.org/records/14635823
Usage: python typing_heart_rate.py GalaxyPPG.zip results.json
"""
import csv, io, json, sys, zipfile
import numpy as np
z = zipfile.ZipFile(sys.argv[1])
names = set(z.namelist())
def rows(f): return csv.DictReader(io.StringIO(z.read(f).decode('utf8', 'replace')))
out = []
for i in range(2, 25):
    p = f'P{i:02d}'; b = f'Dataset/{p}/'
    op, sess = {}, []
    for e in rows(b + 'Event.csv'):
        if e['status'] == 'ENTER': op[e['session']] = int(e['timestamp']) / 1000
        elif e['session'] in op: sess.append((e['session'], op.pop(e['session']), int(e['timestamp']) / 1000))
    pol = np.array([[int(r['phoneTimestamp']) / 1000, float(r['hr'])] for r in rows(b + 'PolarH10/HR.csv') if r['hr'] and float(r['hr']) > 0])
    pol[:, 0] -= round((pol[0, 0] - sess[0][1]) / 3600) * 3600
    dev = {}
    f = b + 'GalaxyWatch/HR.csv'
    if f in names:
        dev['watch'] = np.array([[int(r['timestamp']) / 1000, float(r['hr'])] for r in rows(f) if r['hrStatus'] == '1' and float(r['hr']) > 0]).reshape(-1, 2)
    f = b + 'E4/HR.csv'
    if f in names:
        dev['e4'] = np.array([[int(r['timestamp']) / 1e6, float(r['value'])] for r in rows(f)]).reshape(-1, 2)
    for name, d in dev.items():
        if len(d) < 100: continue
        grid = np.arange(sess[0][1], sess[-1][2])
        def at(x, t):
            k = np.clip(np.searchsorted(x[:, 0], t), 1, len(x) - 1)
            gap = np.minimum(abs(x[k, 0] - t), abs(x[k - 1, 0] - t))
            v = np.interp(t, x[:, 0], x[:, 1]); v[gap > 3] = np.nan
            return v
        best = min(range(-40, 41), key=lambda L: np.nanmedian(abs(at(d, grid + L) - at(pol, grid))))
        for s, a, c in sess:
            t = np.arange(a + 15, c)
            x, r = at(d, t + best), at(pol, t)
            ok = ~np.isnan(x) & ~np.isnan(r)
            if ok.sum() < 30: continue
            e = x[ok] - r[ok]
            out.append(dict(p=p, dev=name, s=s, n=int(ok.sum()), cover=float(ok.mean()), lag=best, ref=float(r[ok].mean()), got=float(x[ok].mean()), mae=float(abs(e).mean()), bias=float(e.mean()), off10=float((abs(e) > 10).mean())))
json.dump(out, open(sys.argv[2], 'w'))
for dv in ('watch', 'e4'):
    q = [o for o in out if o['dev'] == dv]
    print(dv, 'lags', sorted({o['p']: o['lag'] for o in q}.values()))
    for s in dict.fromkeys(o['s'] for o in q):
        g = [o for o in q if o['s'] == s]
        m = lambda k: np.median([o[k] for o in g])
        print(f"{s:16} n{len(g):3} ref {m('ref'):5.0f} bias {m('bias'):6.1f} mae {m('mae'):5.1f} max {max(o['mae'] for o in g):5.1f} off10 {np.mean([o['off10'] for o in g])*100:4.0f}% cover {m('cover'):.2f}")
