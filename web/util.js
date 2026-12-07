// Small DOM and file helpers shared by all UI modules.
export const $ = (id) => document.getElementById(id);

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Read a numeric form field; throws a message naming the field when it is empty or not a number.
export const num = (id) => {
  const v = parseFloat($(id).value);
  if (!Number.isFinite(v)) throw new Error(`${id}: number required`);
  return v;
};
export const int = (id) => {
  const v = parseInt($(id).value, 10);
  if (!Number.isInteger(v)) throw new Error(`${id}: integer required`);
  return v;
};

// Show a status message in an element, with class 'ok' or 'err' (empty text clears it).
export const say = (id, text, cls = '') => { $(id).textContent = text; $(id).className = cls; };

// Offer content as a file download.
export const dl = (name, content, type = 'text/plain') => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
