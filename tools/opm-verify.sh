#!/bin/sh
# External verification loop (needs: pip install --user opm opm-simulators; internet only for the SPE1 control). ResModel itself never simulates.
set -e; T=${1:-/tmp/opmverify}; H=$(cd "$(dirname "$0")" && pwd); mkdir -p $T/spe1
node $H/make-sample-deck.mjs $T/flat; node $H/make-sample-deck.mjs $T/act actnum; node $H/make-sample-deck.mjs $T/sched schedule; node $H/make-faulted-deck.mjs $T/faulted
[ -f $T/spe1/SPE1CASE1.DATA ] || curl -sf -o $T/spe1/SPE1CASE1.DATA https://raw.githubusercontent.com/OPM/opm-tests/master/spe1/SPE1CASE1.DATA
for d in flat/SAMPLE.DATA act/ACTNUM.DATA sched/SCHEDULE.DATA faulted/FAULTED.DATA spe1/SPE1CASE1.DATA; do echo "== $d"; (cd $T/$(dirname $d) && python3 $H/opm_run.py $(basename $d) run 2>&1 | grep -E "^(PARSE|LOAD|RUN)|rror"; grep -E "^(Warnings|Problems)" *.PRT); done
python3 $H/opm_check_schedule.py $T/sched
python3 $H/opm_check_nnc.py $T/faulted FAULTED
# round 4 variants; faceConnections(grid, 1e-4, {pinchTol: 0.001}) must equal OPM on all of them (exit 1 on any mismatch)
for v in jfault dip; do node $H/make-faulted-deck.mjs $T/f_$v $v; (cd $T/f_$v && python3 $H/opm_run.py FAULTED.DATA run 2>&1 | grep -E "^(PARSE|LOAD|RUN)|rror"); python3 $H/opm_check_nnc.py $T/f_$v FAULTED; done
for v in listric pinch; do node $H/make-faulted-deck.mjs $T/f_$v $v; (cd $T/f_$v && python3 $H/opm_run.py FAULTED.DATA run 2>&1 | grep -E "^(PARSE|LOAD|RUN)|rror"); python3 $H/opm_check_nnc.py $T/f_$v FAULTED; done
# optional: another builder's fixture dir (fault_actnum.grdecl + expected_nnc.json): sh tools/opm-verify.sh T FIXTURE_DIR
if [ -n "$2" ]; then node $H/make-fixture-deck.mjs $2 $T/f_fixture; (cd $T/f_fixture && python3 $H/opm_run.py FAULTED.DATA run 2>&1 | grep -E "^(PARSE|LOAD|RUN)|rror"); python3 $H/opm_check_nnc.py $T/f_fixture FAULTED; fi
