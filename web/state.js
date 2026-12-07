// Shared mutable UI state. Modules read and write fields on S instead of module-level variables.
import * as WF from '../src/workflows.js';

export const S = {
  project: null,                         // open GeoProj project ({manifest, files, validation})
  grid: null,                            // grid selected in the grid dropdown
  prop: null,                            // property selected for coloring (null = layer index)
  view: { rx: -1.0, rz: 0.6, zoom: 1 },  // camera: tilt, rotation, zoom
  pvt: null,                             // metric tables from the fluid panel
  wells: new Map(),                      // id -> {item, las, path}
};

export const ensureProject = () => {
  if (!S.project) S.project = WF.newProject('Zeuglodon Modeler project');
  return S.project;
};
