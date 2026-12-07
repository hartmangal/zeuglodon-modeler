# External check: the non-neighbour connections OPM derives from the corner-point geometry (NNC1/NNC2 in the EGRID Flow writes) vs the pairs src/gridding.js faceConnections predicted. usage: python3 opm_check_nnc.py DIR FAULTED
import sys, json
from opm.io.ecl import EclFile
d, name = sys.argv[1], sys.argv[2]; exp = json.load(open(d + '/nnc-expected.json'))
f = EclFile('%s/%s.EGRID' % (d, name)); a = [int(x) for x in f['NNC1']]; b = [int(x) for x in f['NNC2']]
opm = set(tuple(sorted(p)) for p in zip(a, b)); ours = set(tuple(p) for p in exp['nnc'])
print('OPM NNC pairs', len(opm), '| ours', len(ours), '| only in OPM', len(opm - ours), '| only in ours', len(ours - opm))
if opm - ours: print(' only OPM (first 8):', sorted(opm - ours)[:8])
if ours - opm: print(' only ours (first 8):', sorted(ours - opm)[:8])
sys.exit(0 if opm == ours else 1)
