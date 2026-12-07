import sys
from opm.io.parser import Parser
d = Parser().parse(sys.argv[1])
print('OPM parsed OK, keywords:', len(d)); print(' '.join(k.name for k in d))
