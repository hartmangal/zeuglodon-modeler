# External verification only: parse, load and run a deck with pip OPM (opm + opm-simulators). ResModel itself never simulates.
# usage: python3 opm_run.py DECK.DATA [run]   (run in a scratch dir: OPM writes output files next to the deck)
import sys
from opm.io.parser import Parser
from opm.io.ecl_state import EclipseState
from opm.io.schedule import Schedule
from opm.io.summary import SummaryConfig
path = sys.argv[1]
deck = Parser().parse(path); print('PARSE ok, keywords:', len(deck))
st = EclipseState(deck); g = st.grid(); print('LOAD ok, grid %d x %d x %d' % (g.nx, g.ny, g.nz), 'active', g.nactive)
if len(sys.argv) > 2 and sys.argv[2] == 'run':
    from opm.simulators import BlackOilSimulator
    sch = Schedule(deck, st); sim = BlackOilSimulator(deck, st, sch, SummaryConfig(deck, st, sch))
    sim.step_init()
    while not sim.check_simulation_finished(): sim.step()
    print('RUN ok, finished:', sim.check_simulation_finished(), 'report steps:', sim.current_step())
    sim.step_cleanup()
