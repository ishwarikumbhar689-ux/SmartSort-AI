/* ---------------- Config ---------------- */
// Frontend calls /api (Vite proxy in dev, or same-origin when served by the backend).
const API_BASE = (window.SMARTSORT_API_BASE) || '/api';

/* ---------------- State ---------------- */
let historyData = []; // guest fallback only: in-memory, session lifetime
let currentResult = null;
let currentInputs = null;
let authToken = localStorage.getItem('smartsort_token') || null;
let currentUser = null; // { id, name, email } once logged in
let isComparing = false; // Guard against concurrent/duplicate requests

function authHeaders(){
  return authToken ? { 'Authorization': 'Bearer ' + authToken } : {};
}

const POPULAR = [
  { a: 'iPhone 16 Pro', b: 'Samsung Galaxy S25 Ultra', category: 'Smartphones' },
  { a: 'PlayStation 5 Pro', b: 'Xbox Series X', category: 'Gaming' },
  { a: 'MacBook Air M3', b: 'Dell XPS 13', category: 'Laptops' },
  { a: 'Sony WH-1000XM5', b: 'Bose QuietComfort Ultra', category: 'Headphones & Audio' },
  { a: 'Nikon Z6 III', b: 'Canon EOS R6 II', category: 'Cameras' }
];

const PRODUCT_SUGGESTIONS = [
  'iPhone 16 Pro','iPhone 15','Samsung Galaxy S25 Ultra','Samsung Galaxy Z Fold 6','Google Pixel 9 Pro',
  'OnePlus 12','MacBook Air M3','MacBook Pro 14 M4','Dell XPS 13','Lenovo ThinkPad X1 Carbon','HP Spectre x360',
  'Sony WH-1000XM5','Bose QuietComfort Ultra','Apple AirPods Pro 2','PlayStation 5 Pro','Xbox Series X',
  'Nintendo Switch 2','Nikon Z6 III','Canon EOS R6 II','Fujifilm X-T5','Apple Watch Series 10','Samsung Galaxy Watch 7',
  'Tesla Model 3','Tesla Model Y','LG C4 OLED TV','Samsung QN90D','Dyson V15 Detect','iRobot Roomba Combo'
];

/* ---------------- Router ---------------- */
const PAGES = ['home','compare','results','history','about'];
function navigate(page){
  if(!PAGES.includes(page)) page = 'home';
  PAGES.forEach(p => {
    document.getElementById('page-' + p).classList.toggle('active', p === page);
  });
  document.querySelectorAll('[data-nav]').forEach(el => {
    if(el.tagName === 'A') el.classList.toggle('active', el.getAttribute('data-nav') === page);
  });
  document.getElementById('mobileNav').classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  if(page === 'history') renderHistory();
  location.hash = page;
}
window.addEventListener('hashchange', () => navigate(location.hash.replace('#','')));
document.querySelectorAll('[data-nav]').forEach(el => {
  el.addEventListener('click', (e) => { e.preventDefault(); navigate(el.getAttribute('data-nav')); });
});
document.getElementById('menuBtn').addEventListener('click', () => {
  document.getElementById('mobileNav').classList.toggle('open');
});

/* ---------------- Theme ---------------- */
const themeIcon = document.getElementById('themeIcon');
document.getElementById('themeBtn').addEventListener('click', () => {
  const html = document.documentElement;
  const isLight = html.getAttribute('data-theme') === 'light';
  html.setAttribute('data-theme', isLight ? 'dark' : 'light');
  themeIcon.innerHTML = isLight
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
    : '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>';
});

/* ---------------- Popular chips ---------------- */
function buildChips(containerId, onCompare){
  const el = document.getElementById(containerId);
  el.innerHTML = POPULAR.map((p,i) => `<button type="button" class="chip" data-i="${i}">${esc(p.a)} vs ${esc(p.b)}</button>`).join('');
  el.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', () => {
      if (isComparing) return;
      const p = POPULAR[+btn.getAttribute('data-i')];
      document.getElementById('productA').value = p.a;
      document.getElementById('productB').value = p.b;
      document.getElementById('category').value = p.category;
      navigate('compare');
      if(onCompare) runComparison();
    });
  });
}
buildChips('popularChipsHome', true);
buildChips('popularChipsCompare', false);

/* ---------------- Autocomplete ---------------- */
function setupAutocomplete(inputId, listId){
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  let hlIndex = -1;
  input.addEventListener('input', () => {
    const val = input.value.trim().toLowerCase();
    hlIndex = -1;
    if(!val){ list.classList.remove('open'); list.innerHTML=''; return; }
    const matches = PRODUCT_SUGGESTIONS.filter(s => s.toLowerCase().includes(val)).slice(0,6);
    if(!matches.length){ list.classList.remove('open'); list.innerHTML=''; return; }
    list.innerHTML = matches.map(m => `<div class="ac-item">${esc(m)}</div>`).join('');
    list.classList.add('open');
    list.querySelectorAll('.ac-item').forEach((item, idx) => {
      item.addEventListener('mousedown', () => {
        input.value = matches[idx];
        list.classList.remove('open');
      });
    });
  });
  input.addEventListener('keydown', (e) => {
    const items = list.querySelectorAll('.ac-item');
    if(!items.length) return;
    if(e.key === 'ArrowDown'){ e.preventDefault(); hlIndex = Math.min(hlIndex+1, items.length-1); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); hlIndex = Math.max(hlIndex-1, 0); }
    else if(e.key === 'Enter' && hlIndex >= 0){ e.preventDefault(); items[hlIndex].dispatchEvent(new Event('mousedown')); return; }
    else return;
    items.forEach((it,i) => it.classList.toggle('hl', i===hlIndex));
  });
  input.addEventListener('blur', () => setTimeout(() => list.classList.remove('open'), 120));
}
setupAutocomplete('productA','acA');
setupAutocomplete('productB','acB');

/* ---------------- Compare form ---------------- */
const form = document.getElementById('compareForm');
const compareBtn = document.getElementById('compareBtn');
const errorMsg = document.getElementById('errorMsg');
const loading = document.getElementById('loading');
const loadingText = document.getElementById('loadingText');

const loadingMessages = [
  "SORTING SIGNAL FROM SPEC SHEET…","WEIGHING PRICE VS VALUE…","STRESS-TESTING BUILD QUALITY…",
  "BENCHMARKING PERFORMANCE…","TALLYING THE VERDICT…"
];

form.addEventListener('submit', (e) => { e.preventDefault(); runComparison(); });

/* ---------------- Priorities (budget + sliders) ---------------- */
const PRIO_IDS = { price:'prioPrice', performance:'prioPerformance', battery:'prioBattery', camera:'prioCamera', build:'prioBuild' };
const PRIO_VAL_IDS = { price:'valPrice', performance:'valPerformance', battery:'valBattery', camera:'valCamera', build:'valBuild' };
const PRIO_LABELS = { price:'Price', performance:'Performance', battery:'Battery', camera:'Camera', build:'Build' };
const usePrio = document.getElementById('usePriorities');
const prioGrid = document.getElementById('prioGrid');

usePrio.addEventListener('change', () => prioGrid.classList.toggle('disabled', !usePrio.checked));
Object.keys(PRIO_IDS).forEach(k => {
  const el = document.getElementById(PRIO_IDS[k]);
  el.addEventListener('input', () => {
    document.getElementById(PRIO_VAL_IDS[k]).textContent = el.value;
    // Moving a slider automatically turns priorities on
    if(!usePrio.checked){
      usePrio.checked = true;
      prioGrid.classList.remove('disabled');
    }
  });
});

function getPriorities(){
  if(!usePrio.checked) return null;
  const out = {};
  Object.keys(PRIO_IDS).forEach(k => { out[k] = Number(document.getElementById(PRIO_IDS[k]).value); });
  return out;
}

function setPriorities(p){
  if(!p){
    usePrio.checked = false;
    prioGrid.classList.add('disabled');
    return;
  }
  usePrio.checked = true;
  prioGrid.classList.remove('disabled');
  document.getElementById('prioBox').open = true;
  Object.keys(PRIO_IDS).forEach(k => {
    if(p[k] != null){
      document.getElementById(PRIO_IDS[k]).value = p[k];
      document.getElementById(PRIO_VAL_IDS[k]).textContent = p[k];
    }
  });
}

async function runComparison(forceRefresh = false){
  if (isComparing) return;

  errorMsg.style.display = 'none';
  const productA = document.getElementById('productA').value.trim();
  const productB = document.getElementById('productB').value.trim();
  const category = document.getElementById('category').value;
  const purpose = document.getElementById('purpose').value.trim();
  const budget = document.getElementById('budget').value.trim();
  const priorities = getPriorities();
  if(!productA || !productB) return;

  isComparing = true;
  loading.style.display = 'block';
  compareBtn.disabled = true;
  compareBtn.textContent = 'Comparing…';

  let msgIdx = 0;
  const msgInterval = setInterval(() => {
    msgIdx = (msgIdx+1) % loadingMessages.length;
    loadingText.textContent = loadingMessages[msgIdx];
  }, 1300);

  try {
    const data = await fetchComparison(productA, productB, category, purpose, forceRefresh, { budget, priorities });
    currentResult = data;
    currentInputs = { productA, productB, category, purpose, budget, priorities };
    renderResults(data);
    navigate('results');
  } catch (err) {
    console.error(err);
    errorMsg.textContent = err.message || "Couldn't complete that comparison. Try again in a few seconds.";
    errorMsg.style.display = 'block';
  } finally {
    clearInterval(msgInterval);
    loading.style.display = 'none';
    compareBtn.disabled = false;
    compareBtn.textContent = 'Compare products';
    isComparing = false;
  }
}

async function fetchComparison(productA, productB, category, purpose, forceRefresh = false, extras = {}){
  let response;
  try {
    response = await fetch(`${API_BASE}/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ productA, productB, category, purpose, forceRefresh, budget: extras.budget, priorities: extras.priorities })
    });
  } catch (e) {
    throw new Error("Can't reach the server. Is the backend running?");
  }

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}

  if (!response.ok) {
    throw new Error(data?.error || data?.message || `Server error ${response.status}`);
  }
  if (!data) throw new Error("Server returned an empty response.");
  return data;
}

/* ---------------- Helpers & Rendering ---------------- */
function esc(str){
  const d = document.createElement('div');
  d.textContent = str == null ? '' : String(str);
  return d.innerHTML;
}

/* ---------------- Charts (radar + bars, pure SVG/CSS, no libraries) ---------------- */
function cleanCriteria(list){
  if(!Array.isArray(list)) return [];
  return list
    .map(c => ({
      criterion: String(c?.criterion || '').trim().slice(0, 28),
      a: Math.min(10, Math.max(0, Number(c?.scoreA))),
      b: Math.min(10, Math.max(0, Number(c?.scoreB)))
    }))
    .filter(c => c.criterion && Number.isFinite(c.a) && Number.isFinite(c.b))
    .slice(0, 8);
}

function radarSVG(items){
  const cx = 200, cy = 170, R = 105, n = items.length;
  const pt = (i, v) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = (v / 10) * R;
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
  };
  const poly = (vals) => vals.map((v, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ');

  const rings = [2, 4, 6, 8, 10]
    .map(v => `<polygon class="radar-ring" points="${poly(items.map(() => v))}"/>`).join('');
  const axes = items.map((_, i) => {
    const [x, y] = pt(i, 10);
    return `<line class="radar-axis" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  }).join('');
  const labels = items.map((it, i) => {
    const [x, y] = pt(i, 10);
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const lx = cx + (R + 16) * Math.cos(ang);
    const ly = cy + (R + 16) * Math.sin(ang);
    const anchor = Math.abs(Math.cos(ang)) < 0.2 ? 'middle' : (Math.cos(ang) > 0 ? 'start' : 'end');
    const dy = Math.sin(ang) > 0.5 ? 10 : (Math.sin(ang) < -0.5 ? -2 : 4);
    return `<text class="radar-label" x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" text-anchor="${anchor}">${esc(it.criterion)}</text>`;
  }).join('');
  const dotsA = items.map((it, i) => { const [x, y] = pt(i, it.a); return `<circle class="radar-dot a" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5"/>`; }).join('');
  const dotsB = items.map((it, i) => { const [x, y] = pt(i, it.b); return `<circle class="radar-dot b" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5"/>`; }).join('');

  return `<svg class="radar-svg" viewBox="0 36 400 276" role="img" aria-label="Radar chart comparing the two products across criteria">
    ${rings}${axes}
    <polygon class="radar-area a" points="${poly(items.map(i => i.a))}"/>
    <polygon class="radar-area b" points="${poly(items.map(i => i.b))}"/>
    ${dotsA}${dotsB}${labels}
  </svg>`;
}

function buildCharts(data, nameA, nameB){
  const items = cleanCriteria(data.criteriaScores);
  if(items.length < 3) return '';   // radar needs at least 3 axes

  const bars = items.map(it => `
    <div class="cmp-row">
      <div class="cmp-label">${esc(it.criterion)}</div>
      <div class="cmp-line"><span class="cmp-tag a">A</span>
        <div class="cmp-track"><div class="cmp-fill a" style="width:${it.a * 10}%"></div></div>
        <span class="cmp-val a">${it.a.toFixed(1)}</span></div>
      <div class="cmp-line"><span class="cmp-tag b">B</span>
        <div class="cmp-track"><div class="cmp-fill b" style="width:${it.b * 10}%"></div></div>
        <span class="cmp-val b">${it.b.toFixed(1)}</span></div>
    </div>`).join('');

  return `
    <div class="card">
      <div class="block-title">Score Breakdown</div>
      <div class="chart-legend">
        <span><i class="lg a"></i>${nameA}</span>
        <span><i class="lg b"></i>${nameB}</span>
      </div>
      <div class="chart-wrap">${radarSVG(items)}</div>
      <div class="cmp-bars">${bars}</div>
    </div>`;
}

/* ---------------- Follow-up chat ---------------- */
let chatHistory = [];
let chatBusy = false;

function formatAnswer(text){
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^\s*[*-]\s+/gm, '• ')
    .replace(/\n/g, '<br>');
}

function addChatMsg(role, html){
  const box = document.getElementById('chatMsgs');
  if(!box) return null;
  const div = document.createElement('div');
  div.className = 'chat-msg ' + role;
  div.innerHTML = html;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  return div;
}

async function sendFollowup(question){
  question = (question || '').trim();
  if(!question || chatBusy || !currentResult || !currentInputs) return;
  chatBusy = true;

  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('chatSend');
  if(input) input.value = '';
  if(sendBtn) sendBtn.disabled = true;

  addChatMsg('user', esc(question));
  const pending = addChatMsg('bot pending', 'Thinking…');

  try {
    const res = await fetch(`${API_BASE}/compare/followup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        question,
        history: chatHistory,
        context: {
          productA: currentInputs.productA,
          productB: currentInputs.productB,
          category: currentInputs.category,
          purpose: currentInputs.purpose,
          budget: currentInputs.budget,
          priorities: currentInputs.priorities
        },
        result: currentResult
      })
    });
    const data = await readJson(res);
    if(!res.ok) throw new Error(data.error || `Server error ${res.status}`);
    if(!data.answer) throw new Error('Empty answer from server.');

    pending.className = 'chat-msg bot';
    pending.innerHTML = formatAnswer(data.answer);
    chatHistory.push({ role: 'user', content: question }, { role: 'assistant', content: data.answer });
    chatHistory = chatHistory.slice(-12);
  } catch(err){
    pending.className = 'chat-msg bot error';
    pending.textContent = err.message || "Couldn't get an answer. Please try again.";
  } finally {
    chatBusy = false;
    if(sendBtn) sendBtn.disabled = false;
    const box = document.getElementById('chatMsgs');
    if(box) box.scrollTop = box.scrollHeight;
  }
}

function setupChat(){
  chatHistory = [];
  chatBusy = false;
  const form = document.getElementById('chatForm');
  if(!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sendFollowup(document.getElementById('chatInput').value);
  });
  document.querySelectorAll('#chatChips .chip').forEach(chip => {
    chip.addEventListener('click', () => sendFollowup(chip.getAttribute('data-q')));
  });
}

function chatChipsHTML(data){
  const crit = cleanCriteria(data.criteriaScores).slice(0, 2)
    .map(c => `Which one has better ${c.criterion.toLowerCase()}?`);
  const qs = [...crit, 'Is the cheaper one worth it?', 'Are there better alternatives?'].slice(0, 4);
  return qs.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('');
}

function renderResults(data){
  const nameA = esc(currentInputs?.productA || 'Product A');
  const nameB = esc(currentInputs?.productB || 'Product B');

  const winnerName = esc(data.winnerBadge?.winnerName || 'Winner');
  const winnerReason = esc(data.winnerBadge?.reason || '');
  const choice = data.winnerBadge?.winnerChoice;
  const winnerClass = choice === 'Product A' ? 'a' : choice === 'Product B' ? 'b' : 'tie';

  const scoreA = data.overallRating?.scoreA ?? 0;
  const scoreB = data.overallRating?.scoreB ?? 0;

  // Render specifications comparison table
  const specRows = (data.comparisonTable || []).map(s => `
    <tr>
      <td class="lbl">${esc(s.feature)}</td>
      <td class="a">${esc(s.product1)}</td>
      <td class="b">${esc(s.product2)}</td>
    </tr>
  `).join('');

  // Render Pros and Cons lists
  const prosA = (data.prosCons?.productA?.pros || []).map(p => `<li>✔️ ${esc(p)}</li>`).join('');
  const consA = (data.prosCons?.productA?.cons || []).map(c => `<li>❌ ${esc(c)}</li>`).join('');
  const prosB = (data.prosCons?.productB?.pros || []).map(p => `<li>✔️ ${esc(p)}</li>`).join('');
  const consB = (data.prosCons?.productB?.cons || []).map(c => `<li>❌ ${esc(c)}</li>`).join('');

  // Render Best For tags/strings
  const bestForA = Array.isArray(data.bestFor?.productA) ? data.bestFor.productA.join(', ') : (data.bestFor?.productA || '');
  const bestForB = Array.isArray(data.bestFor?.productB) ? data.bestFor.productB.join(', ') : (data.bestFor?.productB || '');

  const chartsHTML = buildCharts(data, nameA, nameB);

  // "Based on your preferences" card
  const inp = currentInputs || {};
  const prefParts = [];
  if (inp.budget) prefParts.push(`Budget: <strong>${esc(inp.budget)}</strong>`);
  if (inp.purpose) prefParts.push(`Purpose: <strong>${esc(inp.purpose)}</strong>`);
  if (inp.priorities) {
    const top = Object.entries(inp.priorities)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${PRIO_LABELS[k] || k} ${v}/5`);
    if (top.length) prefParts.push(`Priorities: <strong>${esc(top.join(' · '))}</strong>`);
  }
  const prefsHTML = (prefParts.length || data.verdictNote)
    ? `<div class="card" style="margin-bottom:24px;">
         <div class="block-title">🎯 Based on your preferences</div>
         ${prefParts.length ? `<p style="line-height:1.8;">${prefParts.join(' &nbsp;·&nbsp; ')}</p>` : ''}
         ${data.verdictNote ? `<p style="line-height:1.6; margin-top:8px;">${esc(data.verdictNote)}</p>` : ''}
       </div>`
    : '';

  document.getElementById('resultsContent').innerHTML = `
    <!-- Verdict / Winner Banner -->
    <div class="verdict">
      <div class="verdict-eyebrow">🏆 SmartSort Verdict</div>
      <div class="verdict-name ${winnerClass}">${choice === 'Tie' ? 'A Close Tie' : `${winnerName} Wins`}</div>
      <p class="verdict-sub">${winnerReason}</p>
      <div class="overall-scores">
        <div class="oscore a"><div class="val">⭐ ${scoreA}</div><div class="lbl">${nameA}</div></div>
        <div class="oscore b"><div class="val">⭐ ${scoreB}</div><div class="lbl">${nameB}</div></div>
      </div>
    </div>

    ${prefsHTML}

    <!-- AI Summary -->
    <div class="card">
      <div class="block-title">AI Summary</div>
      <div class="summary-grid">
        <div class="summary-cell" style="grid-column: span 2;">
          <p>${esc(data.aiSummary)}</p>
        </div>
      </div>
    </div>

    ${chartsHTML}

    <!-- Comparison Table -->
    <div class="card">
      <div class="block-title">Feature & Specifications Comparison</div>
      <table class="spec-table">
        <thead>
          <tr>
            <th>Feature</th>
            <th style="color:var(--amber)">${nameA}</th>
            <th style="color:var(--teal)">${nameB}</th>
          </tr>
        </thead>
        <tbody>
          ${specRows}
        </tbody>
      </table>
    </div>

    <!-- Pros & Cons -->
    <div class="prosconswrap" style="margin-bottom:24px;">
      <div class="card pc-card a">
        <h3>${nameA}</h3>
        <ul class="pc-list">${prosA}</ul>
        <ul class="pc-list cons">${consA}</ul>
      </div>
      <div class="card pc-card b">
        <h3>${nameB}</h3>
        <ul class="pc-list">${prosB}</ul>
        <ul class="pc-list cons">${consB}</ul>
      </div>
    </div>

    <!-- Best For -->
    <div class="card">
      <div class="block-title">Best Suitable For</div>
      <div class="bestfor-grid">
        <div class="bf-cell a"><h4>${nameA}</h4><p>${esc(bestForA)}</p></div>
        <div class="bf-cell b"><h4>${nameB}</h4><p>${esc(bestForB)}</p></div>
      </div>
    </div>

    <!-- AI Recommendation -->
    <div class="card rec-card">
      <div class="block-title">💡 AI Recommendation</div>
      <p style="line-height:1.6;">${esc(data.aiRecommendation)}</p>
    </div>

    <!-- Follow-up chat -->
    <div class="card chat-card">
      <div class="block-title">💬 Ask a follow-up</div>
      <div class="chat-chips" id="chatChips">${chatChipsHTML(data)}</div>
      <div class="chat-msgs" id="chatMsgs"></div>
      <form class="chat-form" id="chatForm" autocomplete="off">
        <input type="text" id="chatInput" maxlength="500" placeholder="e.g. Which one is better for travel?">
        <button type="submit" class="btn-primary chat-send" id="chatSend">Ask</button>
      </form>
    </div>

    <!-- Compare Again / Refresh Buttons -->
    <div class="again-row">
     <button type="button" class="btn-primary" id="refreshBtn">🔄 Refresh this comparison</button>
      <button type="button" class="btn-primary" id="againBtn">Compare two more products</button>
    </div>
  `;

  setupChat();

  const resultsContent = document.getElementById('resultsContent');
  resultsContent.onclick = (e) => {
    if (e.target.id === 'againBtn' || e.target.closest('#againBtn')) {
      document.getElementById('productA').value = '';
      document.getElementById('productB').value = '';
      document.getElementById('purpose').value = '';
      document.getElementById('budget').value = '';
      setPriorities(null);
      navigate('compare');
    }
    if (e.target.id === 'refreshBtn' || e.target.closest('#refreshBtn')) {
      if (!currentInputs) return;
      document.getElementById('productA').value = currentInputs.productA;
      document.getElementById('productB').value = currentInputs.productB;
      document.getElementById('category').value = currentInputs.category || '';
      document.getElementById('purpose').value = currentInputs.purpose || '';
      document.getElementById('budget').value = currentInputs.budget || '';
      setPriorities(currentInputs.priorities || null);
      navigate('compare');
      runComparison(true);
    }
  };
}

/* ---------------- Auth ---------------- */
const authOverlay = document.getElementById('authOverlay');
const authBtn = document.getElementById('authBtn');

function isLoggedIn(){ return !!authToken; }

function updateAuthUI(){
  authBtn.textContent = currentUser ? `Log out (${currentUser.name.split(' ')[0]})` : 'Log in';
}

function openAuthModal(){ authOverlay.classList.add('open'); }
function closeAuthModal(){ authOverlay.classList.remove('open'); }

authBtn.addEventListener('click', () => {
  if(isLoggedIn()){
    authToken = null; currentUser = null;
    localStorage.removeItem('smartsort_token');
    updateAuthUI();
    if(location.hash.replace('#','') === 'history') renderHistory();
  } else {
    openAuthModal();
  }
});
document.getElementById('authClose').addEventListener('click', closeAuthModal);
authOverlay.addEventListener('click', (e) => { if(e.target === authOverlay) closeAuthModal(); });

const tabLogin = document.getElementById('tabLogin');
const tabRegister = document.getElementById('tabRegister');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
tabLogin.addEventListener('click', () => {
  tabLogin.classList.add('active'); tabRegister.classList.remove('active');
  loginForm.style.display = 'block'; registerForm.style.display = 'none';
});
tabRegister.addEventListener('click', () => {
  tabRegister.classList.add('active'); tabLogin.classList.remove('active');
  registerForm.style.display = 'block'; loginForm.style.display = 'none';
});

function applyAuthSuccess(data){
  authToken = data.token;
  currentUser = data.user;
  localStorage.setItem('smartsort_token', authToken);
  updateAuthUI();
  closeAuthModal();
  if(location.hash.replace('#','') === 'history') renderHistory();
}

// Safe JSON reader for auth/history calls (handles empty bodies)
async function readJson(res){
  const text = await res.text();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('loginError'); errEl.textContent = '';
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await readJson(res);
    if(!res.ok) throw new Error(data.error || 'Could not log in');
    applyAuthSuccess(data);
  } catch(err){ errEl.textContent = err.message; }
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('registerError'); errEl.textContent = '';
  const name = document.getElementById('registerName').value.trim();
  const email = document.getElementById('registerEmail').value.trim();
  const password = document.getElementById('registerPassword').value;
  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password })
    });
    const data = await readJson(res);
    if(!res.ok) throw new Error(data.error || 'Could not create account');
    applyAuthSuccess(data);
  } catch(err){ errEl.textContent = err.message; }
});

async function checkAuth(){
  if(!authToken) return;
  try {
    const res = await fetch(`${API_BASE}/auth/me`, { headers: authHeaders() });
    if(!res.ok) throw new Error('expired');
    const data = await res.json();
    currentUser = data.user;
    updateAuthUI();
  } catch(err){
    authToken = null; currentUser = null;
    localStorage.removeItem('smartsort_token');
    updateAuthUI();
  }
}

/* ---------------- Toolbar actions ---------------- */
document.getElementById('saveHistoryBtn').addEventListener('click', async () => {
  if(!currentResult || !currentInputs) return;
  const btn = document.getElementById('saveHistoryBtn');
  const original = btn.innerHTML;

  if(isLoggedIn()){
    try {
      const res = await fetch(`${API_BASE}/history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          productAName: currentInputs.productA,
          productBName: currentInputs.productB,
          category: currentInputs.category,
          purpose: currentInputs.purpose,
          winner: currentResult.winnerBadge?.winnerName || 'Tie',
          result: { ...currentResult, _inputs: { budget: currentInputs.budget || '', priorities: currentInputs.priorities || null } }
        })
      });
      if(!res.ok){ const d = await readJson(res); throw new Error(d.error || 'Could not save'); }
      btn.innerHTML = 'Saved ✓';
    } catch(err){
      btn.innerHTML = 'Save failed';
    }
  } else {
    // Guest fallback: keep it in this tab only, for this session.
    historyData.unshift({
      id: Date.now(),
      nameA: currentInputs.productA,
      nameB: currentInputs.productB,
      category: currentInputs.category,
      winner: currentResult.winnerBadge?.winnerName || 'Tie',
      favorite: false,
      result: currentResult,
      inputs: currentInputs,
      ts: new Date()
    });
    btn.innerHTML = 'Saved (guest) ✓';
  }
  setTimeout(() => { btn.innerHTML = original; }, 1600);
});

document.getElementById('shareBtn').addEventListener('click', async () => {
  if(!currentResult || !currentInputs) return;
  const text = `SmartSort AI verdict: ${currentInputs.productA} vs ${currentInputs.productB} — ${currentResult.winnerBadge?.winnerName} wins. ${currentResult.winnerBadge?.reason}`;
  if(navigator.share){
    try { await navigator.share({ title: 'SmartSort AI Comparison', text }); } catch(e){}
  } else {
    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById('shareBtn');
      const original = btn.innerHTML;
      btn.innerHTML = 'Copied ✓';
      setTimeout(() => { btn.innerHTML = original; }, 1500);
    } catch(e){}
  }
});

document.getElementById('pdfBtn').addEventListener('click', () => { window.print(); });

/* ---------------- History ---------------- */
async function renderHistory(){
  const listEl = document.getElementById('historyList');
  const q = (document.getElementById('historySearch').value || '').trim();

  if(isLoggedIn()){
    listEl.innerHTML = `<div class="empty-state"><p>Loading…</p></div>`;
    let items = [];
    try {
      const res = await fetch(`${API_BASE}/history${q ? '?q=' + encodeURIComponent(q) : ''}`, { headers: authHeaders() });
      const data = await readJson(res);
      if(!res.ok) throw new Error(data.error || 'Could not load history');
      items = data.items || [];
    } catch(err){
      listEl.innerHTML = `<div class="empty-state"><h3>Couldn't load history</h3><p>${esc(err.message)}</p></div>`;
      return;
    }
    if(!items.length){
      listEl.innerHTML = q
        ? `<div class="empty-state"><h3>No matches</h3><p>Try a different search term.</p></div>`
        : `<div class="empty-state"><h3>No comparisons yet</h3><p>Run a comparison and hit "Save to History" to see it here.</p></div>`;
      return;
    }
    listEl.innerHTML = items.map(h => historyRowHTML(h._id, h.productAName, h.productBName, h.category, h.favorite, new Date(h.createdAt))).join('');
    wireHistoryRow(listEl, items, {
      getId: (h) => h._id,
      open: (h) => {
        currentResult = h.result;
        currentInputs = { productA: h.productAName, productB: h.productBName, category: h.category, purpose: h.purpose, budget: h.result?._inputs?.budget || '', priorities: h.result?._inputs?.priorities || null };
        renderResults(h.result);
        navigate('results');
      },
      toggleFav: async (h) => {
        const res = await fetch(`${API_BASE}/history/${h._id}/favorite`, { method: 'PATCH', headers: authHeaders() });
        if(res.ok) renderHistory();
      },
      del: async (h) => {
        const res = await fetch(`${API_BASE}/history/${h._id}`, { method: 'DELETE', headers: authHeaders() });
        if(res.ok) renderHistory();
      }
    });
    return;
  }

  // Guest mode: session-only, in-memory list
  const ql = q.toLowerCase();
  const items = historyData.filter(h => !ql || h.nameA.toLowerCase().includes(ql) || h.nameB.toLowerCase().includes(ql));
  if(!historyData.length){
    listEl.innerHTML = `<div class="empty-state"><h3>No comparisons yet</h3><p>Run a comparison and hit "Save to History" to see it here. <a href="#" id="historyLoginHint" style="color:var(--teal); text-decoration:underline;">Log in</a> to keep history across visits.</p></div>`;
    document.getElementById('historyLoginHint')?.addEventListener('click', (e) => { e.preventDefault(); openAuthModal(); });
    return;
  }
  if(!items.length){
    listEl.innerHTML = `<div class="empty-state"><h3>No matches</h3><p>Try a different search term.</p></div>`;
    return;
  }
  listEl.innerHTML = items.map(h => historyRowHTML(h.id, h.nameA, h.nameB, h.category, h.favorite, h.ts)).join('');
  wireHistoryRow(listEl, items, {
    getId: (h) => h.id,
    open: (h) => { currentResult = h.result; currentInputs = h.inputs; renderResults(h.result); navigate('results'); },
    toggleFav: (h) => { h.favorite = !h.favorite; renderHistory(); },
    del: (h) => { historyData = historyData.filter(x => x.id !== h.id); renderHistory(); }
  });
}

function historyRowHTML(id, nameA, nameB, category, favorite, ts){
  return `
    <div class="history-item" data-id="${id}">
      <div class="hi-names">
        <div class="vs-line"><span class="a">${esc(nameA)}</span> vs <span class="b">${esc(nameB)}</span></div>
        <div class="hi-meta">${esc(category)} · ${ts.toLocaleDateString()} ${ts.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</div>
      </div>
      <div class="hi-actions">
        <button class="hi-btn fav ${favorite ? 'active' : ''}" data-action="fav" data-id="${id}" aria-label="Favorite" title="Favorite">
          <svg class="icon" viewBox="0 0 24 24" style="width:16px;height:16px;"><path d="M12 21s-7-4.4-9.5-9C.7 8.4 3 5 6.5 5c2 0 3.3 1.1 4 2 .7-.9 2-2 4-2 3.5 0 5.8 3.4 4 7-2.5 4.6-9.5 9-9.5 9z"/></svg>
        </button>
        <button class="hi-btn" data-action="delete" data-id="${id}" aria-label="Delete" title="Delete">
          <svg class="icon" viewBox="0 0 24 24" style="width:16px;height:16px;"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/></svg>
        </button>
      </div>
    </div>`;
}

function wireHistoryRow(listEl, items, { getId, open, toggleFav, del }){
  const find = (id) => items.find(x => String(getId(x)) === String(id));
  listEl.querySelectorAll('.history-item').forEach(row => {
    row.addEventListener('click', (e) => {
      if(e.target.closest('.hi-btn')) return;
      const h = find(row.getAttribute('data-id'));
      if(h) open(h);
    });
  });
  listEl.querySelectorAll('[data-action="fav"]').forEach(btn => {
    btn.addEventListener('click', () => { const h = find(btn.getAttribute('data-id')); if(h) toggleFav(h); });
  });
  listEl.querySelectorAll('[data-action="delete"]').forEach(btn => {
    btn.addEventListener('click', () => { const h = find(btn.getAttribute('data-id')); if(h) del(h); });
  });
}
document.getElementById('historySearch').addEventListener('input', renderHistory);

/* ---------------- Init ---------------- */
checkAuth();
navigate(location.hash ? location.hash.replace('#','') : 'home');