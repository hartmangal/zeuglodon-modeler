// Ratio living help panel. Plain JS, offline, same origin. Loads help/help.json. Copyright (c) 2026 Gal Hartman. All rights reserved.
(function () {
  const base = new URL('.', document.currentScript.src).href;
  let data = null, panel;
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const md = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').split(/\n\n/).map(p => /^\d+\. /.test(p) ? '<ol>' + p.split('\n').map(l => '<li>' + l.replace(/^\d+\. /, '') + '</li>').join('') + '</ol>' : '<p>' + p + '</p>').join('');
  async function load() {
    if (data) return data;
    try { data = await (await fetch(base + 'help.json')).json(); } catch (e) { data = null; }
    return data;
  }
  function score(t, q) {
    const w = q.toLowerCase().split(/\W+/).filter(Boolean); if (!w.length) return 1;
    const hs = (t.title + ' ' + t.keywords).toLowerCase(), b = t.body.toLowerCase();
    return w.reduce((s, x) => s + (hs.includes(x) ? 3 : 0) + (b.includes(x) ? 1 : 0), 0);
  }
  function list(q) {
    const items = data.topics.map(t => [score(t, q), t]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0] || a[1].title.localeCompare(b[1].title)).map(x => x[1]);
    const body = panel.querySelector('#help-body');
    const grp = ty => items.filter(t => t.type === ty);
    body.innerHTML = [['workflow', 'Workflows'], ['action', 'How-tos'], ['concept', 'Concepts'], ['troubleshooting', 'Troubleshooting']].map(([ty, h]) => grp(ty).length ? '<h3>' + h + '</h3>' + grp(ty).map(t => '<button class="hl" data-id="' + t.id + '">' + esc(t.title) + '</button>').join('') : '').join('') || '<p>No match.</p>';
  }
  function show(id) {
    const t = data.topics.find(x => x.id === id); if (!t) return;
    const rel = t.related.map(r => data.topics.find(x => x.id === r)).filter(Boolean).map(r => '<button class="hl" data-id="' + r.id + '">' + esc(r.title) + '</button>').join('');
    panel.querySelector('#help-body').innerHTML = '<button class="hl" data-back="1">Back to list</button><h2>' + esc(t.title) + '</h2>' + md(t.body) + (rel ? '<h3>Related</h3>' + rel : '') + '<small>Topic for app version ' + esc(t.app_version) + (t.reviewed ? ', reviewed ' + esc(t.reviewed) : '') + '</small>';
  }
  async function open(id) {
    if (!panel) {
      panel = document.createElement('div'); panel.id = 'help-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Help');
      panel.innerHTML = '<header><input type="search" id="help-q" placeholder="Search help" aria-label="Search help"><button id="help-x" aria-label="Close help">Close</button></header><div id="help-body"></div><div id="help-foot"></div>';
      document.body.appendChild(panel);
      panel.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'help-x') close(); else if (b.dataset.id) show(b.dataset.id); else if (b.dataset.back) list(panel.querySelector('#help-q').value); });
      panel.querySelector('#help-q').addEventListener('input', e => data && list(e.target.value));
    }
    panel.classList.add('open');
    if (!await load()) { panel.querySelector('#help-body').innerHTML = '<p>Help could not load. Serve the app over http (python3 -m http.server 8765) instead of opening the file directly.</p>'; return; }
    panel.querySelector('#help-foot').textContent = 'App ' + data.app_version + ' / help v' + data.help_version + ', updated ' + data.updated + '. ' + data.copyright;
    id ? show(id) : (list(''), panel.querySelector('#help-q').focus());
  }
  function close() { panel && panel.classList.remove('open'); }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') close();
    else if (e.key === '?' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); open(); }
  });
  document.addEventListener('click', e => { const b = e.target.closest('.help-q'); if (b) { e.preventDefault(); open(b.dataset.topic); } });
  document.addEventListener('DOMContentLoaded', () => {
    const o = document.getElementById('help-open'); if (o) o.addEventListener('click', () => open());
    document.querySelectorAll('details[data-help-id] > summary').forEach(s => { const q = document.createElement('button'); q.className = 'help-q'; q.textContent = '?'; q.title = 'Help for this panel'; q.setAttribute('aria-label', 'Help for ' + s.textContent); q.dataset.topic = s.parentElement.dataset.helpId.split(',')[0]; s.appendChild(q); });
  });
})();
