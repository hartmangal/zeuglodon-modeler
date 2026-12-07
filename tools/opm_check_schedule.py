# External check: compares OPM Flow's summary (WOPR/WWIR per well at the end of each report interval) with the state the deck was built to impose (expect.json from make-sample-deck.mjs schedule).
# usage: python3 opm_check_schedule.py DIR   (DIR holds SCHEDULE.SMSPEC and expect.json, after opm_run.py ... run)
import sys, json, datetime
from opm.io.ecl import ESmry
d = sys.argv[1]; ex = json.load(open(d + '/expect.json')); s = ESmry(d + '/SCHEDULE.SMSPEC'); t = list(s['TIME'])
D = lambda x: datetime.date.fromisoformat(x); start = D(ex['start']); bad = 0
ivs = ex['intervals']; ends = [ (D(ivs[k + 1]['from']) if k + 1 < len(ivs) else D(ex['end'])) for k in range(len(ivs)) ]
for iv, end in zip(ivs, ends):
    day = (end - start).days; idx = max(i for i, x in enumerate(t) if abs(x - day) < 1e-6)
    row = []
    for w, st in iv['state'].items():
        key = ('WOPR:' if st['type'] == 'PROD' else 'WWIR:') + w; v = s[key][idx]
        ok = (v < 1e-6) if not st['open'] else (abs(v - st['target']) <= 0.01 * st['target'])
        row.append('%s %s %.1f/%s %s' % (w, 'open' if st['open'] else 'SHUT', v, st['target'] if st['open'] else 0, 'ok' if ok else 'MISMATCH')); bad += (not ok)
    print(iv['from'], '->', end, ' | '.join(row))
print('SCHEDULE CHECK', 'FAILED %d' % bad if bad else 'passed: every well rate matches the imposed state in every interval'); sys.exit(1 if bad else 0)
