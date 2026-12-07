// Viridis (perceptually uniform, colorblind-safe) sampled at 8 points, interpolated linearly.
const VIR = [[68, 1, 84], [70, 50, 127], [54, 92, 141], [39, 127, 142], [31, 161, 135], [74, 194, 109], [159, 218, 58], [253, 231, 37]];

// t in [0,1] -> [r,g,b]
export const col = (t) => {
  t = Math.min(1, Math.max(0, t)) * (VIR.length - 1);
  const i = Math.min(VIR.length - 2, Math.floor(t)), f = t - i;
  return VIR[i].map((v, q) => Math.round(v + (VIR[i + 1][q] - v) * f));
};
