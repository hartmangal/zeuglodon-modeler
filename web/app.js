// Zeuglodon Modeler web app entry point. Display and form glue only: modelling logic is in src/workflows.js.
//   util.js, colormap.js, state.js   shared helpers and UI state
//   viewer.js                        3D grid canvas and camera
//   project-ui.js                    project load/save, item list, grid and property selectors
//   panel-grid.js                    build grid, SGS property
//   panel-wells.js                   LAS import, well path, log blocking
//   panel-volumes.js                 in-place volumes, Monte Carlo
//   panel-simulation.js              fluid/relperm tables, deck export
import { $ } from './util.js';
import { draw, initViewer } from './viewer.js';
import { initProjectPanel } from './project-ui.js';
import { initGridPanels } from './panel-grid.js';
import { initWellsPanel } from './panel-wells.js';
import { initVolumesPanel } from './panel-volumes.js';
import { initSimulationPanels } from './panel-simulation.js';

initProjectPanel();
initViewer();
initGridPanels();
initWellsPanel();
initVolumesPanel();
initSimulationPanels();
draw();
if (location.search.includes('demo=1')) $('demo').click();
