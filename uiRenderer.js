/**
 * UI Renderer, DOM Events, HTML5 Canvas Charts, Modals, and Export (Print/CSV/Excel).
 * Imports pure NASEM calculations from `nasemEngine.js` and application state from `stateManager.js`.
 */

import {
  BREEDS,
  numOr,
  calculateRation,
  evalTierStatuses,
  buildBalanceRows,
  getBalanceSuggestions,
  getMetricAdvice,
  autoBalanceRation,
  buildTmrBatchPlan
} from './nasemEngine.js';

import {
  CATEGORIES,
  CAT_MAP,
  ELECT_CAT,
  EE_CAT,
  CARB_CAT,
  PRESETS,
  MARKET_PRICES_DEC2026,
  BASE_FEED_IDS,
  LAB_KEYS,
  LAB_LIMITS,
  state,
  undoStack,
  pushUndo,
  popUndo,
  esc,
  csvSafeText,
  xmlEsc,
  makeId,
  sanitizeLabMap,
  save,
  load,
  setSaveWarningHandler,
  getFeed,
  getDefaultLabValues,
  isLabEdited,
  countLabOverrides,
  getHerdCostSummary,
  applyRetailMargin,
  applyPriceMap,
  tryAutoFetchPrices,
  deepClone,
  saveScenario,
  clearScenario,
  compareScenarios
} from './stateManager.js';

const calc = () => calculateRation(state.animal, state.items, state.feeds);

let libCat = 'all', libQuery = '';
let dbCat = 'all', dbQuery = '';
let chartAdeq = null, chartStruct = null;

const downloadJson = (filename, obj) => {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const fmt = (n, d = 1) => Number.isFinite(n)
  ? n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d })
  : '—';

const fmtDash = (n, d = 1) => {
  if (n === undefined || n === null || n === '' || !Number.isFinite(Number(n))) return '<span class="text-slate-300" title="Veri eksik">—</span>';
  if (Number(n) === 0) return '<span class="text-slate-300" title="Sıfır (0)">—</span>';
  return fmt(Number(n), d);
};

const toast = (m) => {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = m;
  t.classList.remove('hidden');
  clearTimeout(toast._h);
  toast._h = setTimeout(() => t.classList.add('hidden'), 2400);
};

const feedBuyUrl = (name) => 'https://www.google.com/search?tbm=shop&q=' + encodeURIComponent(name + ' fiyat');

function feedTag(f) {
  if (f.cat === 'mineral') return { cls: 'tag-mineral', txt: 'Mineral' };
  if (f.isForage) return { cls: 'tag-forage', txt: 'Kaba' };
  return { cls: 'tag-conc', txt: 'Kesif' };
}

function buildFeedOptgroups(selectedId) {
  return CATEGORIES.filter(c => c.id !== 'all').map(g => {
    const list = state.feeds.filter(f => (f.cat || (f.isForage ? 'forage' : 'byproduct')) === g.id);
    if (!list.length) return '';
    return `<optgroup label="${g.label}">${list.map(opt => `<option value="${esc(opt.id)}" ${opt.id === selectedId ? 'selected' : ''}>${esc(opt.name)}</option>`).join('')}</optgroup>`;
  }).join('');
}

function renderTabs() {
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let activeBtn = null;
  document.querySelectorAll('.tab-btn').forEach(b => {
    const isActive = b.dataset.tab === state.activeTab;
    b.classList.toggle('active', isActive);
    if (isActive) {
      b.setAttribute('aria-current', 'page');
      activeBtn = b;
    } else {
      b.removeAttribute('aria-current');
    }
  });
  if (activeBtn && activeBtn.parentElement && activeBtn.parentElement.scrollWidth > activeBtn.parentElement.clientWidth && activeBtn.scrollIntoView) {
    activeBtn.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
  }
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + state.activeTab));
  if (state.activeTab === 'summary') {
    setTimeout(() => { chartAdeq && chartAdeq.resize(); chartStruct && chartStruct.resize(); }, 80);
  }
  if (state.activeTab === 'library') renderDB();
}

function getHerdAdvisoryNotes() {
  const a = state.animal;
  const isLact = a.type === 'lactating';
  const out = [];
  const bcsVal = numOr(a.bcs, 3.0);
  if (bcsVal < 2.5) {
    out.push(`Düşük kondisyon puanı (BCS ${fmt(bcsVal, 2)}): vücut rezervleri zayıf; toparlanma için rasyon enerjisini ve kuru madde tüketimini yakından izleyin.`);
  } else if (bcsVal > 3.75) {
    out.push(`Yüksek kondisyon puanı (BCS ${fmt(bcsVal, 2)}): özellikle kuru dönemde ve doğum sonrası yağlı karaciğer/ketozis riski artar; enerji fazlasından kaçının.`);
  }
  const ageVal = numOr(a.age, 54);
  if (ageVal < 42) {
    const autoG = (!a.useTargetAdg && a.type !== 'heifer')
      ? Math.min(450, Math.max(0, Math.round(((42 - ageVal) / 18) * 280)))
      : Math.max(0, numOr(a.adg, 0));
    out.push(`Genç hayvan (${Math.round(ageVal)} ay): büyüme ve kemik gelişimi sürdüğünden rasyon hedeflerine otomatik büyüme payı (${autoG} g/gün CA artışı eşdeğeri NEl, MP, Ca ve P) eklendi.`);
  } else if (ageVal >= 96) {
    out.push(`İleri yaşlı hayvan (${Math.round(ageVal)} ay): özellikle doğum çevresinde Ca/P ve DCAD dengesi yakından takip edilmelidir.`);
  }
  const fca = numOr(a.firstCalvingAge, 24);
  if (fca < 22) {
    out.push(`Erken ilk buzağılama (${Math.round(fca)} ay): 1. laktasyonda büyüme ve süt üretimi çakışır; enerji ve MP açığına dikkat edin.`);
  } else if (fca > 27) {
    out.push(`Geç ilk buzağılama (${Math.round(fca)} ay): uzayan büyütme süresi düvelerde aşırı kondisyon/yağlanma riskini artırabilir.`);
  }
  const ci = numOr(a.calvingInterval, 13);
  if (ci > 14) {
    out.push(`Uzun buzağılama aralığı (${Math.round(ci)} ay): geç laktasyonda aşırı kondisyon birikimine dikkat edin; gereksiz yüksek enerji vermeyin.`);
  }
  return out;
}

function renderAnimalAdvisory() {
  const box = document.getElementById('animal-advisory-box');
  const list = document.getElementById('animal-advisory-list');
  if (!box || !list) return;
  const items = getHerdAdvisoryNotes();
  box.classList.toggle('hidden', items.length === 0);
  list.innerHTML = items.map(t => `<li>${esc(t)}</li>`).join('');
}

function renderAnimalInputs() {
  const a = state.animal;
  const br = BREEDS[a.breed] || BREEDS.holstein;
  if (a.autoMatureBw) a.matureBw = br.matureBw;
  if (a.autoBda) a.bda = Math.round((Number(a.matureBw) || br.matureBw) * 0.066);

  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

  setVal('in-breed', a.breed || 'holstein');
  setVal('in-type', a.type);
  setVal('in-age', a.age ?? 54);
  setVal('in-bw', a.bw);
  setVal('in-preg', a.preg);
  setVal('in-bcs', String(a.bcs ?? 3));
  setVal('in-first-calv', a.firstCalvingAge ?? 24);
  setVal('in-calv-int', a.calvingInterval ?? 12);
  setVal('in-dim', a.dim);
  setVal('in-lact-no', String(a.lactNo || 3));
  setVal('in-milk', a.milk);
  setVal('in-fat', a.fat);
  setVal('in-prot', a.prot);
  setVal('in-lac', a.lac ?? 4.8);
  setVal('in-milk-price', a.milkPrice ?? 19);
  setVal('sum-milk-price', a.milkPrice ?? 19);

  setVal('in-mature-bw', a.matureBw ?? br.matureBw);
  setChk('in-auto-mature', a.autoMatureBw);
  document.getElementById('in-mature-bw').disabled = Boolean(a.autoMatureBw);

  setVal('in-bda', a.bda ?? 43);
  setChk('in-auto-bda', a.autoBda);
  document.getElementById('in-bda').disabled = Boolean(a.autoBda);

  setVal('in-adg', a.adg ?? 680);
  setChk('in-use-adg', a.useTargetAdg || a.type === 'heifer');
  document.getElementById('in-adg').disabled = !(a.useTargetAdg || a.type === 'heifer');

  setVal('in-coat', a.coatCond || 'clean');
  setVal('in-hair', a.hairLen ?? 1);
  setVal('in-temp', a.temp ?? 20);
  setVal('in-prev-temp', a.prevTemp ?? 20);
  setVal('in-wind', a.windSpeed ?? 1);
  setVal('in-stress', a.stress || 'none');
  setChk('in-night-cool', a.nightCooling);
  document.getElementById('in-night-cool').disabled = (a.stress === 'none');

  setChk('in-grazing', a.grazing);
  document.querySelectorAll('input[name="terrain"]').forEach(r => {
    r.checked = r.value === (a.terrain || 'flat');
    r.disabled = !a.grazing;
  });
  setVal('in-graze-dist', a.grazeDist ?? 1);
  setVal('in-graze-trips', a.grazeTrips ?? 1);
  document.getElementById('in-graze-dist').disabled = !a.grazing;
  document.getElementById('in-graze-trips').disabled = !a.grazing;
  document.getElementById('grazing-details').classList.toggle('opacity-50', !a.grazing);

  document.getElementById('wrap-milk').classList.toggle('opacity-50', a.type !== 'lactating');
  document.getElementById('in-milk').disabled = (a.type !== 'lactating');
  const curHeads = Math.max(1, Math.round(Number(a.headCount) || 1));
  const curLead = String(Number(a.leadFactor) || 0);
  setVal('in-head-count', curHeads);
  setVal('in-lead-factor', curLead);
  setVal('rt-head-count', curHeads);
  setVal('rt-lead-factor', curLead);
  document.querySelectorAll('.grp-preset-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.headPreset) === curHeads);
  });
}

function renderRationTable(totalDm) {
  const tbody = document.getElementById('ration-tbody');
  const heads = Math.max(1, Math.round(Number(state.animal.headCount) || 1));
  tbody.innerHTML = state.items.map(it => {
    const f = getFeed(it.feedId);
    const kg = Math.max(0, Number(it.kg) || 0);
    const isActive = it.active !== false;
    const dmFrac = Math.max(0.01, (Number(f.dm) || 100) / 100);
    const rowDm = kg * dmFrac;
    const effKg = isActive ? kg : 0;
    const effDm = isActive ? rowDm : 0;
    const share = totalDm > 0 ? (effDm / totalDm) * 100 : 0;
    const rowCost = effKg * ((Number(f.price) || 0) + (Number(f.freight) || 0));
    const tag = feedTag(f);
    const labEdited = isLabEdited(f.id);
    return `
      <tr class="${isActive ? '' : 'rt-row-inactive'}" data-row-id="${esc(it.id)}">
        <td class="text-center no-print">
          <input type="checkbox" class="rt-active rounded accent-[#059669] w-4 h-4 cursor-pointer" data-id="${esc(it.id)}" ${isActive ? 'checked' : ''} aria-label="${esc(f.name)} aktif" title="Hesaba dahil et / devre dışı bırak" />
        </td>
        <td><span class="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${tag.cls}">${tag.txt}</span></td>
        <td>
          <div class="flex items-center gap-1.5">
            <select class="rt-feed" data-id="${esc(it.id)}">
              ${buildFeedOptgroups(f.id)}
            </select>
            ${labEdited ? `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold lab-badge shrink-0" title="Elle girilmiş laboratuvar analizi aktif">Lab</span>` : ''}
          </div>
        </td>
        <td class="text-right tabular-nums">
          <input type="number" step="${Number.isFinite(Number(f.step)) && Number(f.step) > 0 ? Number(f.step) : 0.5}" min="0" class="rt-kg tabular-nums" data-id="${esc(it.id)}" value="${kg}" />
        </td>
        <td class="text-right font-bold text-[#065f46] bg-[#f8fafc] tabular-nums" data-tmr="${esc(it.id)}">${fmt(effKg * heads, 1)}</td>
        <td class="text-right tabular-nums">
          <input type="number" step="0.1" min="0" class="rt-dm tabular-nums" data-id="${esc(it.id)}" value="${Number(rowDm.toFixed(2))}" title="Kuru madde (kg) girildiğinde HB miktarı otomatik hesaplanır" />
        </td>
        <td class="text-right text-slate-500 tabular-nums" data-share="${esc(it.id)}">%${fmt(share, 1)}</td>
        <td class="text-right tabular-nums">
          <input type="number" step="0.1" min="0" class="rt-price tabular-nums" data-id="${esc(it.id)}" value="${Number(f.price)}" />
        </td>
        <td class="text-right tabular-nums">
          <input type="number" step="0.05" min="0" class="rt-freight tabular-nums" data-id="${esc(it.id)}" value="${Number(f.freight) || 0}" />
          <div class="text-[9px] text-[#047857]/80 font-semibold tabular-nums leading-tight mt-0.5 ${(Number(f.freight) || 0) > 0 ? '' : 'hidden'}" data-freight-dm="${esc(it.id)}">KM: ${fmt((Number(f.freight) || 0) / dmFrac, 2)} ₺</div>
        </td>
        <td class="text-right font-bold text-[#0f172a] tabular-nums" data-cost="${esc(it.id)}">${fmt(rowCost, 2)} ₺</td>
        <td class="text-center no-print whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            <button type="button" class="rt-lab ${labEdited ? 'lab-badge' : 'bg-[#eef2ff] hover:bg-[#e0e7ff] text-[#4f46e5] border border-[#4f46e5]/25'} transition" data-lab-id="${esc(f.id)}" title="EE, NDFD, Na, K, Cl, S laboratuvar analizini düzenle">Lab</button>
            <a href="${feedBuyUrl(f.name)}" target="_blank" rel="noopener noreferrer" class="rt-buy bg-[#ecfdf5] hover:bg-[#d1fae5] text-[#047857] border border-[#10b981]/50 transition" title="Piyasada ara / satın al">Ara</a>
            <button type="button" class="rt-del" data-id="${esc(it.id)}" title="Kaldır" aria-label="Kaldır">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.rt-active').forEach(el => el.addEventListener('change', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) {
      it.active = e.target.checked;
      const tr = e.target.closest('tr');
      if (tr) tr.classList.toggle('rt-row-inactive', !it.active);
      save(); renderResults(true);
    }
  }));
  tbody.querySelectorAll('.rt-feed').forEach(el => el.addEventListener('change', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) { it.feedId = e.target.value; updateAll(); }
  }));
  tbody.querySelectorAll('.rt-kg').forEach(el => el.addEventListener('input', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) {
      it.kg = Math.max(0, parseFloat(e.target.value) || 0);
      const f = getFeed(it.feedId);
      const dmFrac = Math.max(0.01, (Number(f.dm) || 100) / 100);
      const dmInp = Array.from(tbody.querySelectorAll('.rt-dm')).find(x => x.dataset.id === String(it.id));
      if (dmInp && dmInp !== document.activeElement) dmInp.value = Number((it.kg * dmFrac).toFixed(2));
      save(); renderResults(true);
    }
  }));
  tbody.querySelectorAll('.rt-dm').forEach(el => el.addEventListener('input', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) {
      const f = getFeed(it.feedId);
      const dmFrac = Math.max(0.01, (Number(f.dm) || 100) / 100);
      const dmVal = Math.max(0, parseFloat(e.target.value) || 0);
      it.kg = Math.round((dmVal / dmFrac) * 100) / 100;
      const kgInp = Array.from(tbody.querySelectorAll('.rt-kg')).find(x => x.dataset.id === String(it.id));
      if (kgInp && kgInp !== document.activeElement) kgInp.value = it.kg;
      save(); renderResults(true);
    }
  }));
  tbody.querySelectorAll('.rt-price').forEach(el => el.addEventListener('input', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) { const f = getFeed(it.feedId); const v = Math.max(0, numOr(e.target.value, 0)); f.price = v; f.basePrice = v; state.userPriceOverrides[f.id] = true; save(); renderResults(true); }
  }));
  tbody.querySelectorAll('.rt-freight').forEach(el => el.addEventListener('input', e => {
    const it = state.items.find(x => x.id === e.target.dataset.id);
    if (it) { getFeed(it.feedId).freight = Math.max(0, parseFloat(e.target.value) || 0); save(); renderResults(true); }
  }));
  tbody.querySelectorAll('.rt-lab').forEach(el => el.addEventListener('click', e => {
    openLabModal(e.currentTarget.dataset.labId);
  }));
  tbody.querySelectorAll('.rt-del').forEach(el => el.addEventListener('click', e => {
    state.items = state.items.filter(x => x.id !== e.currentTarget.dataset.id);
    updateAll();
  }));
}

function renderDB() {
  document.getElementById('db-total-badge').textContent = `${state.feeds.length} Kayıt`;
  const labCount = countLabOverrides();
  const labBadgeEl = document.getElementById('db-lab-badge');
  if (labBadgeEl) {
    labBadgeEl.classList.toggle('hidden', labCount === 0);
    labBadgeEl.textContent = `${labCount} Lab Düzenleme`;
  }
  const catsEl = document.getElementById('db-cats');
  catsEl.innerHTML = CATEGORIES.map(c => `<button type="button" data-cat="${c.id}" class="cat-pill px-2.5 py-1 rounded text-xs font-semibold border border-slate-300 ${dbCat === c.id ? 'active' : 'bg-white text-slate-700 hover:border-[#059669]'}">${c.label}</button>`).join('');
  catsEl.querySelectorAll('.cat-pill').forEach(btn => btn.addEventListener('click', () => { dbCat = btn.dataset.cat; renderDB(); }));

  const q = dbQuery.trim().toLocaleLowerCase('tr-TR');
  const filtered = state.feeds.filter(f => {
    const cat = f.cat || (f.isForage ? 'forage' : 'byproduct');
    return (dbCat === 'all' || cat === dbCat) && (!q || f.name.toLocaleLowerCase('tr-TR').includes(q));
  });

  const tbody = document.getElementById('db-tbody');
  const labCellCls = (fid, k) => (state.userLabOverrides && state.userLabOverrides[fid] && state.userLabOverrides[fid][k]) ? 'font-bold text-[#4f46e5] bg-[#eef2ff]' : '';
  tbody.innerHTML = filtered.map(f => {
    const tag = feedTag(f);
    const labEdited = isLabEdited(f.id);
    return `
      <tr class="hover:bg-slate-50">
        <td class="py-2 px-2 font-semibold text-[#0f172a]">${esc(f.name)}${labEdited ? ` <span class="px-1.5 py-0.5 rounded text-[9px] font-bold lab-badge ml-1" title="Özel laboratuvar analizi girildi">Lab</span>` : ''}</td>
        <td class="py-2 px-2"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${tag.cls}">${CAT_MAP[f.cat] || tag.txt}</span></td>
        <td class="py-2 px-2 text-right">${fmt(f.dm, 0)}</td>
        <td class="py-2 px-2 text-right font-semibold">${fmtDash(f.nel, 2)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.cp, 1)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.rdpPct, 0)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.ndf, 1)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.adf, 1)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.nfc, 1)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 'ee')}">${fmtDash(f.ee, 1)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 'ndfd')}">${fmtDash(f.ndfd, 0)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.ca, 2)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.p, 2)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 'na')}">${fmtDash(f.na, 2)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 'k')}">${fmtDash(f.k, 2)}</td>
        <td class="py-2 px-2 text-right">${fmtDash(f.mg, 2)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 'cl')}">${fmtDash(f.cl, 2)}</td>
        <td class="py-2 px-2 text-right ${labCellCls(f.id, 's')}">${fmtDash(f.s, 2)}</td>
        <td class="py-2 px-2 text-right font-bold text-[#047857] whitespace-nowrap">${fmt(f.price, 2)}${(() => {
          if (state.userPriceOverrides && state.userPriceOverrides[f.id]) return '<span class="px-1.5 py-0.5 rounded text-[9px] font-bold status-high ml-1" title="Kullanıcı tarafından elle girildi">Elle</span>';
          const src = state.priceSourceMap && state.priceSourceMap[f.id];
          if (src === 'direct') return '<span class="px-1.5 py-0.5 rounded text-[9px] font-bold status-ok ml-1" title="Ticaret borsası tescil fiyatı">Borsa</span>';
          if (src === 'indexed') return '<span class="px-1.5 py-0.5 rounded text-[9px] font-bold lab-badge ml-1" title="Alt kategori / karma yem endeksi">Endeks</span>';
          if (src === 'fx') return '<span class="px-1.5 py-0.5 rounded text-[9px] font-bold status-neutral ml-1" title="TCMB USD/TRY kuru bazlı">Kur</span>';
          return '';
        })()}</td>
        <td class="py-2 px-2 text-center no-print whitespace-nowrap">
          <button type="button" data-lab-id="${esc(f.id)}" class="db-lab px-2 py-1 rounded ${labEdited ? 'lab-badge' : 'bg-[#eef2ff] hover:bg-[#e0e7ff] text-[#4f46e5] border border-[#4f46e5]/25'} text-[10px] font-bold mr-1 transition" title="EE, NDFD, Na, K, Cl, S laboratuvar analizini düzenle">Lab</button>
          <a href="${feedBuyUrl(f.name)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center px-2 py-1 rounded bg-[#ecfdf5] hover:bg-[#d1fae5] text-[#047857] border border-[#10b981]/50 text-[10px] font-bold mr-1 transition" title="Piyasada ara / satın al">Ara</a>
          <button type="button" data-add-id="${esc(f.id)}" class="db-add px-2.5 py-1 rounded bg-[#059669] hover:bg-[#065f46] text-white text-[10px] font-bold transition">+ Ekle</button>${!BASE_FEED_IDS.has(f.id) ? ` <button type="button" data-del-feed="${esc(f.id)}" class="db-del-feed px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold transition" title="Özel yemi sil">Sil</button>` : ''}
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.db-lab').forEach(btn => btn.addEventListener('click', () => {
    openLabModal(btn.dataset.labId);
  }));
  tbody.querySelectorAll('.db-add').forEach(btn => btn.addEventListener('click', () => {
    const f = getFeed(btn.dataset.addId);
    state.items.push({ id: makeId(), feedId: f.id, kg: f.cat === 'mineral' ? 0.1 : (f.isForage ? 2 : 1) });
    toast(`"${f.name}" rasyona eklendi.`);
    updateAll();
  }));
  tbody.querySelectorAll('.db-del-feed').forEach(btn => btn.addEventListener('click', () => {
    const fid = btn.dataset.delFeed;
    state.feeds = state.feeds.filter(x => x.id !== fid);
    state.items = state.items.filter(x => x.feedId !== fid);
    if (state.userLabOverrides && state.userLabOverrides[fid]) delete state.userLabOverrides[fid];
    toast('Özel yem silindi.');
    updateAll();
  }));
}

function renderLibraryModal() {
  const catsEl = document.getElementById('lib-cats');
  catsEl.innerHTML = CATEGORIES.map(c => `<button type="button" data-cat="${c.id}" class="cat-pill px-2.5 py-1 rounded text-xs font-semibold border border-slate-300 ${libCat === c.id ? 'active' : 'bg-white text-slate-700 hover:border-[#059669]'}">${c.label}</button>`).join('');
  catsEl.querySelectorAll('.cat-pill').forEach(btn => btn.addEventListener('click', () => { libCat = btn.dataset.cat; renderLibraryModal(); }));

  const q = libQuery.trim().toLocaleLowerCase('tr-TR');
  const filtered = state.feeds.filter(f => {
    const cat = f.cat || (f.isForage ? 'forage' : 'byproduct');
    return (libCat === 'all' || cat === libCat) && (!q || f.name.toLocaleLowerCase('tr-TR').includes(q));
  });
  document.getElementById('lib-count').textContent = `${filtered.length} / ${state.feeds.length} yem listeleniyor`;
  document.getElementById('lib-grid').innerHTML = filtered.map(f => {
    const tag = feedTag(f);
    return `
      <div class="rounded-lg border border-slate-200 bg-white p-3 flex flex-col justify-between gap-2.5 hover:border-[#059669]/60 transition">
        <div>
          <div class="flex items-start justify-between gap-2">
            <h4 class="text-xs font-bold text-[#0f172a] leading-snug">${esc(f.name)}</h4>
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${tag.cls}">${CAT_MAP[f.cat] || tag.txt}</span>
          </div>
          <div class="grid grid-cols-3 gap-1 mt-2 text-center bg-slate-50 rounded p-1.5 text-[11px] tabular-nums">
            <div><span class="text-slate-500 block text-[9px]">KM</span><strong>%${fmt(f.dm, 0)}</strong></div>
            <div><span class="text-slate-500 block text-[9px]">HP</span><strong>%${fmt(f.cp, 1)}</strong></div>
            <div><span class="text-slate-500 block text-[9px]">NEl</span><strong>${fmt(f.nel, 2)}</strong></div>
          </div>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-[#047857] tabular-nums">${fmt(f.price, 2)} ₺/kg</span>
          <div class="flex items-center gap-1.5">
            <a href="${feedBuyUrl(f.name)}" target="_blank" rel="noopener noreferrer" class="px-2 py-1 rounded bg-[#ecfdf5] hover:bg-[#d1fae5] text-[#047857] border border-[#10b981]/50 text-[10px] font-bold transition" title="Piyasada ara">Ara</a>
            <button type="button" data-add-id="${esc(f.id)}" class="lib-add px-2.5 py-1 rounded bg-[#059669] hover:bg-[#065f46] text-white text-[11px] font-bold transition">+ Ekle</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('lib-grid').querySelectorAll('.lib-add').forEach(btn => btn.addEventListener('click', () => {
    const f = getFeed(btn.dataset.addId);
    state.items.push({ id: makeId(), feedId: f.id, kg: f.cat === 'mineral' ? 0.1 : (f.isForage ? 2 : 1) });
    toast(`"${f.name}" rasyona eklendi.`);
    updateAll();
  }));
}

function getAnalyticalNotes(req, sup, isLact) {
  const notes = [];
  if (sup.nel - req.nelReq < -0.8) notes.push(`NEl açığı (${fmt(sup.nel - req.nelReq, 2)} Mcal/gün): yüksek enerjili tahıl veya nişasta kaynağı artırılmalıdır.`);
  if (sup.nel - req.nelReq > 2.2) notes.push(`NEl fazlası (+${fmt(sup.nel - req.nelReq, 2)} Mcal/gün): konsantre yem payı optimize edilerek birim maliyet düşürülebilir.`);
  if (sup.mp - req.mpReq < -95) notes.push(`MP açığı (${fmt(sup.mp - req.mpReq, 0)} g/gün): RUP içeriği yüksek protein kaynağı (soya, DDGS vb.) ilave edilmelidir.`);
  if (sup.mp - req.mpReq > 220) notes.push(`MP fazlası (+${fmt(sup.mp - req.mpReq, 0)} g/gün): azot atılımını ve maliyeti azaltmak için protein düzeyi dengelenebilir.`);
  if (sup.forageNdfPct < req.forageNdfMin) notes.push(`Kaba yem NDF düzeyi (%${fmt(sup.forageNdfPct, 1)}) eşik değerin (%${req.forageNdfMin}) altındadır; subakut rumen asidozu (SARA) riski artabilir.`);
  if (sup.nfcPct > req.nfcMax) notes.push(`NFC oranı (%${fmt(sup.nfcPct, 1)}) üst sınırı (%${req.nfcMax}) aşmaktadır; rumen tamponlayıcı (NaHCO₃) ve yapısal lif kontrol edilmelidir.`);
  if (sup.caPRatio < 1.2) notes.push(`Ca/P oranı (${fmt(sup.caPRatio, 2)}) önerilen minimum düzeyin (1,20) altındadır.`);
  const bwScale = Math.max(0.5, (numOr(state.animal.bw, 650)) / 650);
  const totalNpnKg = state.items.filter(x => x.active !== false && (x.feedId === 'urea' || x.feedId === 'slow_urea' || x.feedId === 'anionic_salt')).reduce((s, x) => s + Math.max(0, Number(x.kg) || 0), 0);
  const totalFatKg = state.items.filter(x => x.active !== false && (x.feedId === 'veg_oil' || x.feedId === 'bypass_fat')).reduce((s, x) => s + Math.max(0, Number(x.kg) || 0), 0);
  const npnSafeCap = req.dmiReq * 0.005;
  if (totalNpnKg > npnSafeCap + 0.001) notes.push(`Yüksek üre/NPN (${fmt(totalNpnKg, 2)} kg/gün): güvenli üst sınır DMI'nin %0,5'i (${fmt(npnSafeCap, 3)} kg/gün); amonyak toksisitesi riskine dikkat edin.`);
  if (totalFatKg > 0.50 * bwScale + 0.01) notes.push(`Yüksek ek yağ (${fmt(totalFatKg, 2)} kg/gün): toplam ek yağ ~${fmt(0.50 * bwScale, 2)} kg/gün üzerine çıktığında rumen lif sindirimi düşebilir.`);
  if (sup.dm > 0.01 && sup.dcad < -150) notes.push(`Kritik düşük DCAD (${fmt(sup.dcad, 0)} mEq/kg KM): ağır metabolik asidoz riski! Güvenli geçiş dönemi aralığı −100 ile −150 mEq/kg KM arasındadır.`);
  if (sup.dm > 0.01 && state.animal.type === 'dry' && sup.dcad > 100) notes.push(`Kuru dönemde yüksek DCAD (${fmt(sup.dcad, 0)} mEq/kg KM): doğum sonrası süt humması riski artabilir; anyonik rasyon değerlendirilmelidir.`);
  if (sup.dm > 0.01 && sup.ndfPct < req.ndfMin) notes.push(`Toplam NDF (%${fmt(sup.ndfPct, 1)}) önerilen minimum düzeyin (%${req.ndfMin}) altındadır.`);
  if (sup.dm > 0.01 && sup.rdp < req.rdpReq * 0.9) notes.push(`RDP açığı (${fmt(sup.rdp - req.rdpReq, 0)} g/gün): mikrobiyal protein sentezi sınırlanabilir.`);
  if (sup.dm > 0.01 && sup.ca < req.caReq * 0.9) notes.push(`Kalsiyum (Ca) yetersiz (${fmt(sup.ca, 1)} / ${fmt(req.caReq, 1)} g/gün).`);
  if (sup.dm > 0.01 && sup.p < req.pReq * 0.9) notes.push(`Fosfor (P) yetersiz (${fmt(sup.p, 1)} / ${fmt(req.pReq, 1)} g/gün).`);
  for (const hn of getHerdAdvisoryNotes()) notes.push(hn);
  if (isLact && req.leadFactor > 0) notes.push(`Güvenlik payı (%${req.leadFactor}) aktif: gereksinimler ${fmt(state.animal.milk, 1)} yerine ${fmt(req.targetMilk, 1)} kg/gün süt hedefi üzerinden hesaplandı.`);
  if (isLact && sup.milkFromNel + 1.5 < req.targetMilk) notes.push(`Enerji sınırlaması: mevcut rasyon ${fmt(sup.milkFromNel, 1)} kg/gün süt üretimini desteklemektedir.`);
  return notes;
}

function renderEnvAgeImpact(req) {
  const climEl = document.getElementById('impact-climate');
  const grazeEl = document.getElementById('impact-grazing');
  const ageEl = document.getElementById('impact-age');
  if (!req) return;
  const env = req.envImpact || {};
  const age = req.ageImpact || {};

  if (climEl) {
    const dmiTxt = env.dmiPctDelta ? `${env.dmiPctDelta > 0 ? '+' : ''}${fmt(env.dmiPctDelta, 1)}% DMI` : 'DMI değişimsiz';
    const nelTxt = env.nelMaintPctDelta ? `${env.nelMaintPctDelta > 0 ? '+' : ''}${fmt(env.nelMaintPctDelta, 1)}% bakım NEl` : 'bakım NEl değişimsiz';
    if (env.effHeatStress && env.effHeatStress !== 'none') {
      const sLbl = { mild: 'Hafif sıcak stresi', moderate: 'Orta sıcak stresi', severe: 'Ağır sıcak stresi' }[env.effHeatStress] || 'Sıcak stresi';
      climEl.textContent = `${fmt(env.temp, 0)} °C · ${sLbl}${env.nightCooling ? ' (gece serinletmeli)' : ''}: ${dmiTxt}, ${nelTxt}`;
    } else if (env.temp > 25) {
      climEl.textContent = `${fmt(env.temp, 0)} °C · Yüksek sıcaklık: ${dmiTxt}, ${nelTxt}`;
    } else if (env.temp < 10) {
      climEl.textContent = `${fmt(env.temp, 0)} °C · Soğuk/rüzgâr (${fmt(env.wind, 0)} km/saat): ${dmiTxt}, ${nelTxt}`;
    } else {
      climEl.textContent = `${fmt(env.temp, 0)} °C · Termonötr ortam (ek stres payı yok)`;
    }
  }

  if (grazeEl) {
    grazeEl.textContent = env.grazing
      ? `Mera aktif (${fmt(env.totalKm, 2)} km/gün): +${fmt(env.walkGrazeMcal, 2)} Mcal/gün ek bakım NEl`
      : 'Ahır içi barındırma (+0,00 Mcal yürüyüş payı)';
  }

  if (ageEl) {
    const matPct = Math.round((age.matRatio || 1) * 100);
    if (age.effectiveAdgG > 0) {
      ageEl.textContent = `${Math.round(age.ageMonths || 54)} ay (olgunluk %${matPct}): ${Math.round(age.effectiveAdgG)} g/gün büyüme (+${fmt(age.nelGain, 2)} Mcal NEl, +${fmt(age.mpGain, 0)} g MP)`;
    } else {
      ageEl.textContent = `Ergin (${Math.round(age.ageMonths || 54)} ay · olgunluk %${matPct}): ek büyüme payı yok`;
    }
  }
}

function renderResults(updateCellsOnly = false) {
  const { req, sup } = calc();
  const isLact = state.animal.type === 'lactating';
  const clampPct = (v) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
  const setKpiVisual = (cardId, badgeId, barId, st, pct) => {
    const card = document.getElementById(cardId);
    const b = document.getElementById(badgeId);
    const bar = document.getElementById(barId);
    const cardStateCls = st.cls === 'status-ok'
      ? 'kpi-state-ok'
      : (st.cls === 'status-low' ? 'kpi-state-danger' : (st.cls === 'status-high' ? 'kpi-state-warn' : 'kpi-state-neutral'));
    const barCls = st.cls === 'status-ok' ? 'kpi-bar-ok' : (st.cls === 'status-low' ? 'kpi-bar-low' : (st.cls === 'status-high' ? 'kpi-bar-high' : 'kpi-bar-neutral'));
    if (card) {
      card.classList.remove('kpi-state-ok', 'kpi-state-warn', 'kpi-state-danger', 'kpi-state-neutral');
      card.classList.add(cardStateCls);
    }
    if (b) { b.textContent = st.text; b.className = `kpi-badge ${st.cls}`; }
    if (bar) { bar.style.width = `${clampPct(pct).toFixed(1)}%`; bar.className = `kpi-progress-fill ${barCls}`; }
  };
  const hasDm = sup.dm > 0.01;
  const tier = evalTierStatuses(req, sup, state.animal.type);

  // 1. DMI
  document.getElementById('kpi-dm').textContent = fmt(sup.dm, 2) + ' kg';
  const dmPct = hasDm && req.dmiReq > 0 ? (sup.dm / req.dmiReq) * 100 : 0;
  document.getElementById('kpi-dm-sub').textContent = hasDm
    ? `Hedef: ${fmt(req.dmiReq, 1)} kg · %${Math.round(dmPct)} karşılıyor${isLact ? ` (Sınır: ${fmt(req.dmiFill, 1)})` : ''}`
    : `Hedef tüketim: ${fmt(req.dmiReq, 1)} kg/gün`;
  setKpiVisual('kpi-card-dm', 'kpi-dm-badge', 'kpi-dm-bar', tier.dmSt, dmPct);

  // 2. NEl
  document.getElementById('kpi-nel').textContent = fmt(sup.nel, 2) + ' Mcal';
  const nelPct = hasDm && req.nelReq > 0 ? (sup.nel / req.nelReq) * 100 : 0;
  document.getElementById('kpi-nel-sub').textContent = hasDm
    ? `Hedef: ${fmt(req.nelReq, 1)} Mcal · %${Math.round(nelPct)} karşılıyor`
    : `Hedef enerji: ${fmt(req.nelReq, 1)} Mcal/gün`;
  setKpiVisual('kpi-card-nel', 'kpi-nel-badge', 'kpi-nel-bar', tier.nelSt, nelPct);

  // 3. MP
  document.getElementById('kpi-mp').textContent = fmt(sup.mp, 0) + ' g';
  const mpPct = hasDm && req.mpReq > 0 ? (sup.mp / req.mpReq) * 100 : 0;
  document.getElementById('kpi-mp-sub').textContent = hasDm
    ? `Hedef: ${fmt(req.mpReq, 0)} g · %${Math.round(mpPct)} karşılıyor`
    : `Hedef protein: ${fmt(req.mpReq, 0)} g/gün`;
  setKpiVisual('kpi-card-mp', 'kpi-mp-badge', 'kpi-mp-bar', tier.mpSt, mpPct);

  // 4. Süt Potansiyeli (NEl / MP)
  document.getElementById('kpi-milk-nel').textContent = isLact ? fmt(sup.milkFromNel, 1) : '—';
  document.getElementById('kpi-milk-mp').textContent = isLact ? fmt(sup.milkFromMp, 1) : '—';
  const minMilk = Math.min(sup.milkFromNel, sup.milkFromMp);
  const milkSubEl = document.getElementById('kpi-milk-sub');
  if (milkSubEl) {
    milkSubEl.textContent = !isLact
      ? 'Süt dışı dönem'
      : (req.targetMilk > 0 ? `Hedef: ${fmt(req.targetMilk, 1)} kg · Sınırlayan: ${sup.milkFromNel <= sup.milkFromMp ? 'Enerji' : 'Protein'}` : 'Hedef: 0 kg/gün');
  }
  let milkSt;
  if (!isLact || req.targetMilk <= 0) milkSt = { text: 'Süt Dışı', cls: 'status-neutral' };
  else if (!hasDm) milkSt = { text: 'Veri Yok', cls: 'status-neutral' };
  else if (minMilk - req.targetMilk < -2.5) milkSt = { text: '⚠ Artırılmalı', cls: 'status-low' };
  else if (minMilk - req.targetMilk < -1.0) milkSt = { text: 'Kabul Edilebilir', cls: 'status-high' };
  else if (Math.abs(sup.milkFromNel - sup.milkFromMp) > 3.0) milkSt = { text: 'Enerji/Protein Farkı', cls: 'status-high' };
  else if (minMilk - req.targetMilk > 3.5) milkSt = { text: 'Kabul Edilebilir', cls: 'status-high' };
  else milkSt = { text: 'Optimal', cls: 'status-ok' };
  const milkPct = (isLact && hasDm && req.targetMilk > 0) ? (minMilk / req.targetMilk) * 100 : 0;
  setKpiVisual('kpi-card-milk', 'kpi-milk-badge', 'kpi-milk-bar', milkSt, milkPct);

  // 5. Ham Yağ (EE % KM)
  const eeEl = document.getElementById('kpi-ee');
  const eeSubEl = document.getElementById('kpi-ee-sub');
  if (eeEl) eeEl.textContent = hasDm ? '%' + fmt(sup.eePct, 2) : '—';
  if (eeSubEl) eeSubEl.textContent = `Güvenli üst sınır: ≤ %${fmt(req.eeMax, 1)} KM`;
  const eePct = hasDm && req.eeMax > 0 ? (sup.eePct / req.eeMax) * 100 : 0;
  setKpiVisual('kpi-card-ee', 'kpi-ee-badge', 'kpi-ee-bar', tier.eeSt, eePct);

  // 6. DCAD (mEq/kg KM)
  const dcadEl = document.getElementById('kpi-dcad');
  const dcadSubEl = document.getElementById('kpi-dcad-sub');
  if (dcadEl) dcadEl.textContent = hasDm ? `${sup.dcad >= 0 ? '+' : ''}${fmt(sup.dcad, 0)} mEq` : '—';
  if (dcadSubEl) dcadSubEl.textContent = state.animal.type === 'dry' ? 'Kuru hedef: −150…+50 mEq/kg' : 'İdeal aralık: +200…+450 mEq/kg';
  const dcadPct = !hasDm ? 0 : (state.animal.type === 'dry' ? ((sup.dcad + 250) / 500) * 100 : (sup.dcad / 500) * 100);
  setKpiVisual('kpi-card-dcad', 'kpi-dcad-badge', 'kpi-dcad-bar', tier.dcadSt, dcadPct);

  // 7. Günlük Yem / Grup Maliyeti
  const { headCount: heads, dailyGroupCost, monthlyGroupCost, dailyGroupAsFed: grpDayTmr, monthlyGroupTon: grpMonthTon } = getHerdCostSummary(req, sup);
  const econ = sup.econ || {};
  const costLblEl = document.getElementById('kpi-cost-label');
  if (costLblEl) costLblEl.textContent = heads > 1 ? `Grup Maliyeti (${heads} Baş/Gün)` : 'Günlük Yem Maliyeti';
  document.getElementById('kpi-cost').textContent = heads > 1 ? `${fmt(dailyGroupCost, 0)} ₺` : `${fmt(sup.cost, 2)} ₺`;
  document.getElementById('kpi-cost-sub').textContent = (isLact && econ.actualMilk > 0)
    ? (heads > 1
      ? `1 baş: ${fmt(sup.cost, 2)} ₺ · IOFC: ${econ.iofcHead >= 0 ? '+' : ''}${fmt(econ.iofcHead, 0)} ₺/baş · Aylık net: ${fmt(econ.iofcGroupMonth, 0)} ₺`
      : `1 L süt: ${fmt(econ.costPerMilk, 2)} ₺ · Elde kalan (IOFC): ${econ.iofcHead >= 0 ? '+' : ''}${fmt(econ.iofcHead, 2)} ₺/gün`)
    : (heads > 1
      ? `1 baş: ${fmt(sup.cost, 2)} ₺ · Aylık: ${fmt(monthlyGroupCost, 0)} ₺`
      : (isLact ? 'Süt verimi: 0 kg' : 'Süt dışı dönem'));
  const dmCost = hasDm ? sup.cost / sup.dm : 0;
  const freightShare = sup.cost > 0 ? (sup.freightCost / sup.cost) * 100 : 0;
  const costSt = (!hasDm || sup.cost <= 0)
    ? { text: 'Yem Yok', cls: 'status-neutral' }
    : (freightShare >= 15 ? { text: `Nakliye %${Math.round(freightShare)}`, cls: 'status-high' } : { text: `${fmt(dmCost, 2)} ₺/kg KM`, cls: 'status-ok' });
  const costPct = (!hasDm || sup.cost <= 0) ? 0 : (sup.feedCost / sup.cost) * 100;
  setKpiVisual('kpi-card-cost', 'kpi-cost-badge', 'kpi-cost-bar', costSt, costPct);

  document.getElementById('foot-tmr').textContent = fmt(grpDayTmr, 1);
  document.getElementById('grp-heads').textContent = `${heads} baş`;
  document.getElementById('grp-tmr').textContent = `${fmt(grpDayTmr, 1)} kg`;
  const grpTmrMonthEl = document.getElementById('grp-tmr-month');
  if (grpTmrMonthEl) grpTmrMonthEl.textContent = `Aylık: ${fmt(grpMonthTon, 2)} ton TMR`;
  const rtGrpPill = document.getElementById('rt-grp-pill');
  if (rtGrpPill) rtGrpPill.textContent = `Günlük TMR: ${fmt(grpDayTmr, 1)} kg · Aylık: ${fmt(grpMonthTon, 2)} ton`;
  document.getElementById('grp-cost-day').textContent = `${fmt(dailyGroupCost, 2)} ₺`;
  document.getElementById('grp-cost-split').textContent = `Yem: ${fmt(sup.feedCost * heads, 0)} ₺ · Nakliye: ${fmt(sup.freightCost * heads, 0)} ₺`;
  document.getElementById('grp-cost-month').textContent = `${fmt(monthlyGroupCost, 0)} ₺`;

  // Derived metrics
  document.getElementById('sub-fc-ratio').textContent = `%${fmt(sup.foragePct, 1)} / %${fmt(sup.concPct, 1)}`;
  document.getElementById('sub-cp-pct').textContent = `%${fmt(sup.cpPct, 2)}`;
  document.getElementById('sub-nel-dens').textContent = `${fmt(sup.nelDensity, 2)} Mcal/kg`;
  document.getElementById('sub-dm-cost').textContent = sup.dm > 0 ? `${fmt(sup.cost / sup.dm, 2)} ₺/kg` : '—';

  // Ration table footer & inline cell refresh
  document.getElementById('foot-asfed').textContent = fmt(sup.asFed, 2);
  document.getElementById('foot-dm').textContent = fmt(sup.dm, 2);
  document.getElementById('foot-freight').textContent = fmt(sup.freightCost, 2) + ' ₺';
  document.getElementById('foot-cost').textContent = fmt(sup.cost, 2) + ' ₺';
  if (updateCellsOnly) {
    state.items.forEach(it => {
      const f = getFeed(it.feedId);
      const kg = Math.max(0, Number(it.kg) || 0);
      const isActive = it.active !== false;
      const dmFrac = Math.max(0.01, (Number(f.dm) || 100) / 100);
      const rowDm = kg * dmFrac;
      const effKg = isActive ? kg : 0;
      const effDm = isActive ? rowDm : 0;
      const sid = String(it.id);
      const tmrEl = Array.from(document.querySelectorAll('[data-tmr]')).find(el => el.dataset.tmr === sid);
      const shEl = Array.from(document.querySelectorAll('[data-share]')).find(el => el.dataset.share === sid);
      const coEl = Array.from(document.querySelectorAll('[data-cost]')).find(el => el.dataset.cost === sid);
      if (tmrEl) tmrEl.textContent = fmt(effKg * heads, 1);
      if (shEl) shEl.textContent = '%' + fmt(sup.dm > 0 ? (effDm / sup.dm) * 100 : 0, 1);
      if (coEl) coEl.textContent = fmt(effKg * ((Number(f.price) || 0) + (Number(f.freight) || 0)), 2) + ' ₺';
      Array.from(document.querySelectorAll('.rt-kg')).filter(el => el.dataset.id === sid).forEach(inp => {
        if (inp !== document.activeElement && Math.abs(Number(inp.value) - kg) > 1e-6) inp.value = kg;
      });
      Array.from(document.querySelectorAll('.rt-dm')).filter(el => el.dataset.id === sid).forEach(inp => {
        const roundedDm = Number(rowDm.toFixed(2));
        if (inp !== document.activeElement && Math.abs(Number(inp.value) - roundedDm) > 1e-6) inp.value = roundedDm;
      });
      Array.from(document.querySelectorAll('.rt-price')).filter(el => el.dataset.id === sid).forEach(inp => {
        if (inp !== document.activeElement && Number(inp.value) !== Number(f.price)) inp.value = Number(f.price);
      });
      Array.from(document.querySelectorAll('.rt-freight')).filter(el => el.dataset.id === sid).forEach(inp => {
        if (inp !== document.activeElement && Number(inp.value) !== (Number(f.freight) || 0)) inp.value = Number(f.freight) || 0;
      });
      const fdEl = Array.from(document.querySelectorAll('[data-freight-dm]')).find(el => el.dataset.freightDm === sid);
      if (fdEl) {
        const fr = Number(f.freight) || 0;
        fdEl.classList.toggle('hidden', fr <= 0);
        fdEl.textContent = `KM: ${fmt(fr / dmFrac, 2)} ₺`;
      }
    });
  }

  // Balance table
  const rows = buildBalanceRows(req, sup, state.animal.type);
  document.getElementById('balance-tbody').innerHTML = rows.map(([name, unit, r, v, dec, st]) => {
    const diff = (v - r >= 0 ? '+' : '') + fmt(v - r, dec);
    const pct = r > 0 ? Math.round((v / r) * 100) : 0;
    return `<tr class="hover:bg-[#f0fdf7]">
      <td class="py-2.5 px-2.5 font-medium text-slate-800">${name}</td>
      <td class="py-2.5 px-2.5 text-right text-slate-500">${unit}</td>
      <td class="py-2.5 px-2.5 text-right text-slate-600 tabular-nums">${fmt(r, dec)}</td>
      <td class="py-2.5 px-2.5 text-right font-bold text-[#0f172a] tabular-nums">${fmt(v, dec)}</td>
      <td class="py-2.5 px-2.5 text-right text-slate-600 tabular-nums">${diff}</td>
      <td class="py-2.5 px-2.5 text-right font-semibold text-slate-700 tabular-nums">%${pct}</td>
      <td class="py-2.5 px-2.5 text-center"><span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${st.cls}">${st.text}</span></td>
    </tr>`;
  }).join('');

  // Academic analytical notes
  const notes = getAnalyticalNotes(req, sup, isLact);

  const overall = document.getElementById('overall-badge');
  const critCount = rows.filter(r => r[5].cls === 'status-low').length;
  const accCount = rows.filter(r => r[5].cls === 'status-high').length;
  if (critCount > 0) {
    overall.textContent = `⚠ ${critCount} Kritik Parametre`;
    overall.className = 'px-2.5 py-0.5 rounded-full text-xs font-bold status-low';
  } else if (accCount > 0 || notes.length > 0) {
    overall.textContent = accCount > 0 ? `Kabul Edilebilir (${accCount} Hafif Sapma)` : `${notes.length} Not İncelenmeli`;
    overall.className = 'px-2.5 py-0.5 rounded-full text-xs font-bold status-high';
  } else {
    overall.textContent = 'Rasyon Dengeli (Optimal)';
    overall.className = 'px-2.5 py-0.5 rounded-full text-xs font-bold status-ok';
  }
  if (notes.length === 0) {
    document.getElementById('academic-notes').innerHTML = '<li>Tüm temel enerji (NEl), metabolize protein (MP), yapısal lif (NDF) ve makro mineral (Ca, P) kısıtları NASEM (2021) referans aralıkları içerisindedir.</li>';
  } else {
    document.getElementById('academic-notes').innerHTML = notes.map(n => `<li class="flex gap-2"><span class="text-[#059669] font-bold">▪</span><span>${n}</span></li>`).join('');
  }

  renderEnvAgeImpact(req);
  renderAnimalAdvisory();
  renderEconBcsPanel(req, sup, heads, isLact);
  renderScenarioPanel();
  renderTmrPanel();
  updateCharts(req, sup);
}

let _printingTmrCard = false;

function renderTmrPanel() {
  const tbody = document.getElementById('tmr-tbody');
  if (!tbody) return;
  if (!state.tmr || typeof state.tmr !== 'object') {
    state.tmr = { feedingsPerDay: 2, targetDmPct: 50, fixedBatchKg: 0 };
  }
  const feedEl = document.getElementById('tmr-feedings');
  const dmEl = document.getElementById('tmr-target-dm');
  const fixEl = document.getElementById('tmr-fixed-batch');
  if (feedEl && feedEl !== document.activeElement) feedEl.value = String(state.tmr.feedingsPerDay || 2);
  if (dmEl && dmEl !== document.activeElement) dmEl.value = String(state.tmr.targetDmPct ?? 50);
  if (fixEl && fixEl !== document.activeElement) fixEl.value = String(state.tmr.fixedBatchKg || 0);
  document.querySelectorAll('.tmr-batch-preset').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.tmrBatch) === (Number(state.tmr.fixedBatchKg) || 0));
  });

  const plan = buildTmrBatchPlan({
    animal: state.animal,
    items: state.items,
    feeds: state.feeds,
    feedingsPerDay: state.tmr.feedingsPerDay,
    targetTmrDmPct: state.tmr.targetDmPct,
    fixedBatchKg: state.tmr.fixedBatchKg
  });

  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  setTxt('tmr-batch-total', `${fmt(plan.finalBatchKg, 1)} kg`);
  setTxt('tmr-batch-scope', plan.mode === 'fixed'
    ? `Sabit parti (~${fmt(plan.coveredHeads, 1)} başlık yem)`
    : `${plan.heads} baş · ${plan.feedings} öğün/gün`);
  setTxt('tmr-dm-pct', `%${fmt(plan.finalTmrDmPct, 1)}`);
  setTxt('tmr-dm-sub', plan.waterAddLiters > 0
    ? `Su öncesi: %${fmt(plan.currentTmrDmPct, 1)} KM`
    : (plan.targetTmrDmPct > 0 ? `Hedef %${plan.targetTmrDmPct} KM (su gerekmedi)` : 'Doğal karışım nemi'));
  setTxt('tmr-water-val', `${fmt(plan.waterAddLiters, 0)} L`);
  setTxt('tmr-water-sub', plan.waterAddLiters > 0
    ? (plan.mode === 'fixed' ? '1 sabit parti için' : `Günlük toplam: ${fmt(plan.waterAddLiters * plan.feedings, 0)} L`)
    : 'Su eklenmesine gerek yok');
  setTxt('tmr-daily-total', `${fmt(plan.dailyGroupTotalKg, 1)} kg`);
  setTxt('tmr-daily-loads', plan.mode === 'fixed'
    ? `Günlük ihtiyaç: ~${fmt(plan.dailyGroupTotalKg / Math.max(1, plan.finalBatchKg), 1)} parti`
    : `${plan.feedings} eşit yükleme × ${fmt(plan.finalBatchKg, 1)} kg`);

  if (plan.steps.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-4 text-center text-slate-500">Yükleme listesi oluşturmak için aktif yem ekleyin.</td></tr>';
    return;
  }

  tbody.innerHTML = plan.steps.map(st => {
    const rowCls = st.isWater ? 'bg-sky-50/70' : '';
    const badge = st.handWeigh
      ? '<span class="ml-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold status-high">Elle Tart</span>'
      : '';
    return `
      <tr class="${rowCls}">
        <td class="py-2 px-2.5 text-center font-extrabold text-[#065f46]">${st.stepNo}</td>
        <td class="py-2 px-2.5 whitespace-nowrap"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${st.isWater ? 'bg-sky-100 text-sky-800 border border-sky-200' : 'bg-slate-100 text-slate-700'}">${esc(st.group)}</span></td>
        <td class="py-2 px-2.5 font-semibold text-[#0f172a]">${esc(st.name)}${badge}</td>
        <td class="py-2 px-2.5 text-right font-semibold text-slate-800 tabular-nums">${fmt(st.batchKg, st.handWeigh ? 2 : 1)} ${st.isWater ? 'L' : 'kg'}</td>
        <td class="py-2 px-2.5 text-right font-extrabold text-[#065f46] bg-[#f0fdf7]/70 tabular-nums">${fmt(st.cumKg, 1)} kg</td>
        <td class="py-2 px-2.5 text-right text-slate-600 tabular-nums">${fmt(st.dailyGroupKg, 1)} ${st.isWater ? 'L' : 'kg'}</td>
      </tr>
    `;
  }).join('');
}

function buildTmrPrintReport() {
  const container = document.getElementById('print-report');
  if (!container) return;
  const plan = buildTmrBatchPlan({
    animal: state.animal,
    items: state.items,
    feeds: state.feeds,
    feedingsPerDay: state.tmr?.feedingsPerDay ?? 2,
    targetTmrDmPct: state.tmr?.targetDmPct ?? 50,
    fixedBatchKg: state.tmr?.fixedBatchKg ?? 0
  });
  const dateTr = new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
  const handItems = plan.steps.filter(s => s.handWeigh);
  container.innerHTML = `
    <div class="pr-header">
      <div>
        <h1 class="pr-title">Mikser Vagon (TMR) Yükleme Kartı</h1>
        <p class="pr-sub">Ahır İçi Tartım, Yükleme Sırası ve Kümülatif Kantar Çizelgesi</p>
      </div>
      <div class="pr-meta">
        <div><strong>Tarih:</strong> ${esc(dateTr)}</div>
        <div><strong>Grup:</strong> ${plan.heads} baş · <strong>Öğün:</strong> ${plan.feedings}/gün</div>
        <div><strong>Mod:</strong> ${plan.mode === 'fixed' ? `Sabit Parti (${fmt(plan.fixedKg, 0)} kg)` : 'Grup Bazlı'}</div>
      </div>
    </div>
    <div class="pr-section">
      <div class="pr-grid">
        <div class="pr-kv"><div class="pr-kv-k">1 Parti Toplam Yük</div><div class="pr-kv-v">${fmt(plan.finalBatchKg, 1)} kg</div></div>
        <div class="pr-kv"><div class="pr-kv-k">Karışım KM Oranı</div><div class="pr-kv-v">%${fmt(plan.finalTmrDmPct, 1)} KM</div></div>
        <div class="pr-kv"><div class="pr-kv-k">Eklenecek Su (1 Parti)</div><div class="pr-kv-v">${fmt(plan.waterAddLiters, 0)} L</div></div>
        <div class="pr-kv"><div class="pr-kv-k">Günlük Grup Toplam</div><div class="pr-kv-v">${fmt(plan.dailyGroupTotalKg, 1)} kg</div></div>
      </div>
    </div>
    <div class="pr-section-table">
      <h2 class="pr-h2">Sıralı Yükleme ve Kümülatif Kantar Tablosu</h2>
      <table class="pr-table">
        <thead>
          <tr>
            <th class="ctr">Sıra</th>
            <th>Grup</th>
            <th>Yem Maddesi</th>
            <th class="num">Bu Parti (kg/L)</th>
            <th class="num">KANTAR (Kümülatif kg)</th>
            <th class="num">Günlük Grup</th>
          </tr>
        </thead>
        <tbody>
          ${plan.steps.map(st => `<tr>
            <td class="ctr"><strong>${st.stepNo}</strong></td>
            <td>${esc(st.group)}</td>
            <td><strong>${esc(st.name)}</strong>${st.handWeigh ? ' [ELLE TART]' : ''}</td>
            <td class="num">${fmt(st.batchKg, st.handWeigh ? 2 : 1)} ${st.isWater ? 'L' : 'kg'}</td>
            <td class="num" style="font-size:11px;color:#1e3a5f;"><strong>${fmt(st.cumKg, 1)} kg</strong></td>
            <td class="num">${fmt(st.dailyGroupKg, 1)} ${st.isWater ? 'L' : 'kg'}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    ${handItems.length > 0 ? `<div class="pr-section"><h2 class="pr-h2">Elle Tartılacak Mikro / Küçük Miktarlar</h2><div class="pr-notes"><ul>${handItems.map(h => `<li><strong>${esc(h.name)}:</strong> ${fmt(h.batchKg, 2)} kg (parti öncesi hassas terazide tartıp miksere ekleyin)</li>`).join('')}</ul></div></div>` : ''}
    <div class="pr-footer">
      <span>Operatör Notu: Yükleme sırasında her adımda kantar ekranını <strong>KANTAR (Kümülatif kg)</strong> sütununa göre kontrol edin.</span>
      <span>NASEM 2021 Rasyon Sistemi</span>
    </div>
  `;
}

function renderScenarioPanel() {
  const scA = state.scenarios && state.scenarios.A;
  const scB = state.scenarios && state.scenarios.B;
  const formatSlotMeta = (sc) => {
    if (!sc) return 'Henüz kaydedilmedi';
    const r = calculateRation(sc.animal, sc.items, state.feeds);
    const t = sc.savedAt ? new Date(sc.savedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    const h = Math.max(1, Math.round(Number(sc.animal.headCount) || 1));
    return `${h} baş · ${fmt(r.sup.cost, 2)} ₺/baş${t ? ' · ' + t : ''}`;
  };

  for (const [slot, sc] of [['a', scA], ['b', scB]]) {
    const metaEl = document.getElementById(`sc-${slot}-meta`);
    const loadBtn = document.getElementById(`btn-load-sc-${slot}`);
    const clearBtn = document.getElementById(`btn-clear-sc-${slot}`);
    if (metaEl) metaEl.textContent = formatSlotMeta(sc);
    if (loadBtn) loadBtn.classList.toggle('hidden', !sc);
    if (clearBtn) clearBtn.classList.toggle('hidden', !sc);
  }

  const wrap = document.getElementById('sc-compare-wrap');
  const tbody = document.getElementById('sc-compare-tbody');
  if (!wrap || !tbody) return;
  const cmp = compareScenarios();
  if (!cmp) {
    wrap.classList.add('hidden');
    tbody.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');

  const diffBadge = (val, dec, unit, goodDir = 'neutral') => {
    const sign = val > 0 ? '+' : '';
    let cls = 'text-slate-600';
    if (Math.abs(val) > 1e-6) {
      if (goodDir === 'up') cls = val > 0 ? 'text-[#047857] font-bold' : 'text-rose-700 font-bold';
      else if (goodDir === 'down') cls = val < 0 ? 'text-[#047857] font-bold' : 'text-rose-700 font-bold';
      else cls = 'text-[#0f172a] font-semibold';
    }
    return `<span class="${cls}">${sign}${fmt(val, dec)}${unit ? ' ' + unit : ''}</span>`;
  };

  const rows = [
    ['Kuru Madde Tüketimi (DMI)', `${fmt(cmp.a.sup.dm, 2)} kg`, `${fmt(cmp.b.sup.dm, 2)} kg`, diffBadge(cmp.diff.dm, 2, 'kg')],
    ['Net Enerji (NEl)', `${fmt(cmp.a.sup.nel, 2)} Mcal`, `${fmt(cmp.b.sup.nel, 2)} Mcal`, diffBadge(cmp.diff.nel, 2, 'Mcal')],
    ['Metabolize Protein (MP)', `${fmt(cmp.a.sup.mp, 0)} g`, `${fmt(cmp.b.sup.mp, 0)} g`, diffBadge(cmp.diff.mp, 0, 'g')],
    ['Desteklenen Süt (NEl)', `${fmt(cmp.a.sup.milkFromNel, 1)} kg`, `${fmt(cmp.b.sup.milkFromNel, 1)} kg`, diffBadge(cmp.diff.milkFromNel, 1, 'kg', 'up')],
    ['Ham Yağ (EE % KM)', `%${fmt(cmp.a.sup.eePct, 2)}`, `%${fmt(cmp.b.sup.eePct, 2)}`, diffBadge(cmp.diff.eePct, 2, '%')],
    ['DCAD', `${cmp.a.sup.dcad >= 0 ? '+' : ''}${fmt(cmp.a.sup.dcad, 0)} mEq`, `${cmp.b.sup.dcad >= 0 ? '+' : ''}${fmt(cmp.b.sup.dcad, 0)} mEq`, diffBadge(cmp.diff.dcad, 0, 'mEq')],
    ['1 Baş Günlük Maliyet', `${fmt(cmp.a.sup.cost, 2)} ₺`, `${fmt(cmp.b.sup.cost, 2)} ₺`, diffBadge(cmp.diff.cost, 2, '₺', 'down')],
    ['Elde Kalan (IOFC / baş / gün)', `${cmp.a.sup.econ.iofcHead >= 0 ? '+' : ''}${fmt(cmp.a.sup.econ.iofcHead, 2)} ₺`, `${cmp.b.sup.econ.iofcHead >= 0 ? '+' : ''}${fmt(cmp.b.sup.econ.iofcHead, 2)} ₺`, diffBadge(cmp.diff.iofcHead, 2, '₺', 'up')],
    ['Aylık Grup Maliyeti (30 Gün)', `${fmt(cmp.a.groupMonthlyCost, 0)} ₺`, `${fmt(cmp.b.groupMonthlyCost, 0)} ₺`, diffBadge(cmp.diff.groupMonthlyCost, 0, '₺', 'down')]
  ];
  tbody.innerHTML = rows.map(([lbl, aVal, bVal, dHtml]) => `
    <tr>
      <td class="py-2 px-2.5 font-medium text-slate-800">${lbl}</td>
      <td class="py-2 px-2.5 text-right text-slate-600 tabular-nums">${aVal}</td>
      <td class="py-2 px-2.5 text-right font-semibold text-[#0f172a] tabular-nums">${bVal}</td>
      <td class="py-2 px-2.5 text-right tabular-nums">${dHtml}</td>
    </tr>
  `).join('');
}

function renderEconBcsPanel(req, sup, heads, isLact) {
  const econ = sup.econ || {};
  const hasDm = sup.dm > 0.01;
  const setBadge = (id, text, cls) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = text; el.className = `kpi-badge ${cls}`; }
  };
  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  // 1. IOFC
  if (!hasDm || !isLact || econ.actualMilk <= 0) {
    setTxt('econ-iofc-val', '—');
    setTxt('econ-iofc-sub', !hasDm ? 'Rasyona yem ekleyin' : (!isLact ? 'Sadece sağmal dönemde' : 'Süt verimi 0 kg'));
    setBadge('econ-iofc-badge', !hasDm ? 'Veri Yok' : 'Süt Dışı', 'status-neutral');
  } else {
    setTxt('econ-iofc-val', `${econ.iofcHead >= 0 ? '+' : ''}${fmt(econ.iofcHead, 2)} ₺/gün`);
    setTxt('econ-iofc-sub', heads > 1
      ? `Aylık grup net (${heads} baş): ${econ.iofcGroupMonth >= 0 ? '+' : ''}${fmt(econ.iofcGroupMonth, 0)} ₺`
      : `Aylık net (30g): ${econ.iofcGroupMonth >= 0 ? '+' : ''}${fmt(econ.iofcGroupMonth, 0)} ₺ · Gelir: ${fmt(econ.milkRevenueHead, 0)} ₺`);
    if (econ.iofcHead < 0) setBadge('econ-iofc-badge', 'Zarar', 'status-low');
    else if (econ.milkPrice > 0 && econ.feedCostSharePct <= 55) setBadge('econ-iofc-badge', 'Kârlı', 'status-ok');
    else setBadge('econ-iofc-badge', 'Dar Marj', 'status-high');
  }

  // 2. Cost per L milk
  if (!hasDm || !isLact || econ.actualMilk <= 0) {
    setTxt('econ-cpm-val', '—');
    setTxt('econ-cpm-sub', 'Sağmal ve süt > 0 iken hesaplanır');
    setBadge('econ-cpm-badge', '—', 'status-neutral');
  } else {
    setTxt('econ-cpm-val', `${fmt(econ.costPerMilk, 2)} ₺/L`);
    setTxt('econ-cpm-sub', econ.milkPrice > 0 ? `Süt gelirinin %${fmt(econ.feedCostSharePct, 1)}'i yeme gidiyor` : 'Süt satış fiyatı girin');
    if (econ.milkPrice <= 0) setBadge('econ-cpm-badge', 'Fiyat 0', 'status-neutral');
    else if (econ.feedCostSharePct <= 50) setBadge('econ-cpm-badge', 'Çok İyi', 'status-ok');
    else if (econ.feedCostSharePct <= 65) setBadge('econ-cpm-badge', 'Orta', 'status-high');
    else setBadge('econ-cpm-badge', 'Yüksek Pay', 'status-low');
  }

  // 3. Break-even milk
  if (!hasDm || !isLact || econ.milkPrice <= 0) {
    setTxt('econ-be-val', '—');
    setTxt('econ-be-sub', 'Süt fiyatı > 0 iken hesaplanır');
    setBadge('econ-be-badge', '—', 'status-neutral');
  } else {
    setTxt('econ-be-val', `${fmt(econ.breakEvenMilk, 1)} L/gün`);
    setTxt('econ-be-sub', `Güvenlik marjı: ${econ.safetyMarginMilk >= 0 ? '+' : ''}${fmt(econ.safetyMarginMilk, 1)} L/gün`);
    if (econ.safetyMarginMilk >= 5) setBadge('econ-be-badge', 'Güvenli', 'status-ok');
    else if (econ.safetyMarginMilk >= 0) setBadge('econ-be-badge', 'Sınırda', 'status-high');
    else setBadge('econ-be-badge', 'Başa Baş Altı', 'status-low');
  }

  // 4. BCS change days
  if (!hasDm) {
    setTxt('econ-bcs-val', '—');
    setTxt('econ-bcs-sub', 'Rasyona yem ekleyin');
    setBadge('econ-bcs-badge', 'Veri Yok', 'status-neutral');
  } else if (econ.bcsDirection === 'stable' || !econ.bcsDays) {
    setTxt('econ-bcs-val', 'Dengeli');
    setTxt('econ-bcs-sub', `Enerji dengesi: ${econ.nelBalance >= 0 ? '+' : ''}${fmt(econ.nelBalance, 2)} Mcal/gün`);
    setBadge('econ-bcs-badge', 'Dengede', 'status-ok');
  } else {
    setTxt('econ-bcs-val', `${econ.bcsDirection === 'gain' ? '+1' : '−1'} BCS / ${econ.bcsDays} gün`);
    setTxt('econ-bcs-sub', `Enerji dengesi: ${econ.nelBalance >= 0 ? '+' : ''}${fmt(econ.nelBalance, 2)} Mcal/gün`);
    if (econ.bcsDays >= 90) setBadge('econ-bcs-badge', 'Dengeli', 'status-ok');
    else if (econ.bcsDays >= 45) setBadge('econ-bcs-badge', econ.bcsDirection === 'gain' ? 'Hafif Artış' : 'Hafif Kayıp', 'status-high');
    else setBadge('econ-bcs-badge', econ.bcsDirection === 'loss' ? '⚠ Hızlı Kayıp' : '⚠ Hızlı Yağlanma', 'status-low');
  }
}

// Zero-dependency offline HTML5 Canvas Chart engine (HiDPI crisp rendering + interactive hit-testing)
let _barHitboxes = [];
let _donutHitboxes = [];
let _selectedMetricKey = null;
let _hoveredMetricKey = null;

function renderChartInsight(req, sup) {
  const panel = document.getElementById('chart-insight-panel');
  const titleEl = document.getElementById('insight-title');
  const badgeEl = document.getElementById('insight-badge');
  const sumEl = document.getElementById('insight-summary');
  const actEl = document.getElementById('insight-actions');
  if (!panel || !titleEl || !badgeEl || !sumEl || !actEl) return;

  const key = _selectedMetricKey || 'dmi';
  const adv = getMetricAdvice(key, req, sup, state.animal.type, state.items, state.feeds);
  titleEl.textContent = adv.title;
  badgeEl.textContent = adv.status.text;
  badgeEl.className = `kpi-badge ${adv.status.cls}`;
  panel.style.borderLeftColor = adv.status.cls === 'status-low' ? '#dc2626' : (adv.status.cls === 'status-high' ? '#d97706' : '#1e3a5f');
  sumEl.textContent = adv.summary;
  actEl.innerHTML = adv.actions.map(a => `<li class="flex items-start gap-2"><span class="text-[#1e3a5f] font-bold">→</span><span>${esc(a)}</span></li>`).join('');
}

function drawBarChart(canvas, items) {
  if (!canvas || !canvas.getContext) return;
  const parent = canvas.parentElement;
  const w = Math.max(260, parent ? parent.clientWidth : 480);
  const h = Math.max(280, parent ? parent.clientHeight : 320);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const fontSans = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const pad = { top: 24, right: 64, bottom: 26, left: 68 };
  const cw = Math.max(80, w - pad.left - pad.right);
  const ch = Math.max(140, h - pad.top - pad.bottom);
  const rawMax = Math.max(...items.map(it => Number(it.pctVal) || 0), 0);
  const maxVal = Math.max(140, Math.min(250, Math.ceil(rawMax / 25) * 25));

  const ticks = [0, 50, 100];
  if (maxVal >= 150) {
    const step = maxVal > 225 ? 100 : 50;
    for (let t = 150; t < maxVal; t += step) {
      if (maxVal - t >= 25) ticks.push(t);
    }
    if (maxVal - ticks[ticks.length - 1] >= 25) ticks.push(maxVal);
  } else if (maxVal - 100 >= 25) {
    ticks.push(maxVal);
  }

  ctx.font = `600 10.5px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let lastLabelX = -1e9;
  for (const t of ticks) {
    if (t > maxVal) continue;
    const x = Math.round(pad.left + (t / maxVal) * cw) + 0.5;
    if (t !== 100) {
      ctx.strokeStyle = t === 0 ? '#cbd5e1' : '#e5e7eb';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + ch);
      ctx.stroke();
    }
    if (t === 100 || x - lastLabelX >= 36) {
      ctx.fillStyle = t === 100 ? '#1e3a5f' : '#6b7280';
      ctx.font = `${t === 100 ? '700' : '600'} 10.5px ${fontSans}`;
      ctx.fillText('%' + t, x, pad.top + ch + 7);
      lastLabelX = x;
    }
  }

  const n = items.length;
  const rowH = ch / Math.max(1, n);
  const barH = Math.min(18, rowH * 0.58);
  const barLayouts = [];
  _barHitboxes = [];

  for (let i = 0; i < n; i++) {
    const it = items[i];
    const rowTop = pad.top + i * rowH;
    const y = Math.round(rowTop + (rowH - barH) / 2);
    const v = Math.min(maxVal, Math.max(0, Number(it.pctVal) || 0));
    const bw = Math.max(v > 0 ? 4 : 0, Math.min(cw, (v / maxVal) * cw));
    const trackR = 3;
    const isSel = _selectedMetricKey === it.key;
    const isHov = _hoveredMetricKey === it.key;

    if (isSel || isHov) {
      ctx.fillStyle = isSel ? 'rgba(30, 58, 95, 0.07)' : 'rgba(17, 24, 39, 0.03)';
      ctx.fillRect(2, rowTop + 1, w - 4, rowH - 2);
    }

    ctx.fillStyle = isSel ? '#1e3a5f' : '#111827';
    ctx.font = `${isSel ? '700' : '600'} 11px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.label, pad.left - 8, y + barH / 2);

    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + cw - trackR, y);
    ctx.quadraticCurveTo(pad.left + cw, y, pad.left + cw, y + trackR);
    ctx.lineTo(pad.left + cw, y + barH - trackR);
    ctx.quadraticCurveTo(pad.left + cw, y + barH, pad.left + cw - trackR, y + barH);
    ctx.lineTo(pad.left, y + barH);
    ctx.closePath();
    ctx.fill();

    const barCol = it.cls === 'status-low' ? '#dc2626' : (it.cls === 'status-high' ? '#d97706' : '#15803d');
    if (bw > 0) {
      const r = Math.min(3, barH / 2, bw / 2);
      ctx.fillStyle = barCol;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + bw - r, y);
      ctx.quadraticCurveTo(pad.left + bw, y, pad.left + bw, y + r);
      ctx.lineTo(pad.left + bw, y + barH - r);
      ctx.quadraticCurveTo(pad.left + bw, y + barH, pad.left + bw - r, y + barH);
      ctx.lineTo(pad.left, y + barH);
      ctx.closePath();
      ctx.fill();
    }

    if (isSel) {
      ctx.strokeStyle = '#1e3a5f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pad.left - 1, y - 1, cw + 2, barH + 2);
    }

    _barHitboxes.push({ key: it.key, x1: 0, x2: w, y1: rowTop, y2: rowTop + rowH });
    barLayouts.push({ y, bw, item: it });
  }

  const x100 = Math.round(pad.left + (100 / maxVal) * cw) + 0.5;
  ctx.save();
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(x100, pad.top - 4);
  ctx.lineTo(x100, pad.top + ch);
  ctx.stroke();
  ctx.setLineDash([]);

  const badgeTxt = '%100 Hedef';
  ctx.font = `700 10px ${fontSans}`;
  const btw = ctx.measureText(badgeTxt).width;
  const bwPill = Math.ceil(btw + 12);
  const bhPill = 16;
  const bx = Math.max(4, Math.min(w - bwPill - 4, Math.round(x100 - bwPill / 2)));
  const by = 3;
  const br = 4;
  ctx.fillStyle = '#eff4f9';
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx + br, by);
  ctx.lineTo(bx + bwPill - br, by);
  ctx.quadraticCurveTo(bx + bwPill, by, bx + bwPill, by + br);
  ctx.lineTo(bx + bwPill, by + bhPill - br);
  ctx.quadraticCurveTo(bx + bwPill, by + bhPill, bx + bwPill - br, by + bhPill);
  ctx.lineTo(bx + br, by + bhPill);
  ctx.quadraticCurveTo(bx, by + bhPill, bx, by + bhPill - br);
  ctx.lineTo(bx, by + br);
  ctx.quadraticCurveTo(bx, by, bx + br, by);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1e3a5f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeTxt, bx + bwPill / 2, by + bhPill / 2 + 0.5);
  ctx.restore();

  ctx.font = `700 10.5px ${fontSans}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const b of barLayouts) {
    const valTxt = b.item.valText;
    const tw = ctx.measureText(valTxt).width;
    const valX = Math.min(w - Math.ceil(tw) - 6, pad.left + b.bw + 7);
    const cy = b.y + barH / 2;
    const px = valX - 3;
    const py = Math.round(cy - 7.5);
    const pw = Math.ceil(tw) + 6;
    const ph = 15;
    const pr = 3;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.beginPath();
    ctx.moveTo(px + pr, py);
    ctx.lineTo(px + pw - pr, py);
    ctx.quadraticCurveTo(px + pw, py, px + pw, py + pr);
    ctx.lineTo(px + pw, py + ph - pr);
    ctx.quadraticCurveTo(px + pw, py + ph, px + pw - pr, py + ph);
    ctx.lineTo(px + pr, py + ph);
    ctx.quadraticCurveTo(px, py + ph, px, py + ph - pr);
    ctx.lineTo(px, py + pr);
    ctx.quadraticCurveTo(px, py, px + pr, py);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = b.item.cls === 'status-low' ? '#991b1b' : (b.item.cls === 'status-high' ? '#92400e' : '#166534');
    ctx.fillText(valTxt, valX, cy + 0.5);
  }
}

function drawDoughnutChart(canvas, labels, vals, colors, keys) {
  if (!canvas || !canvas.getContext) return;
  const parent = canvas.parentElement;
  const w = Math.max(220, parent ? parent.clientWidth : 300);
  const h = Math.max(240, parent ? parent.clientHeight : 250);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const fontSans = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const cleanVals = vals.map(v => Math.max(0, Number(v) || 0));
  const total = cleanVals.reduce((a, b) => a + b, 0);
  const activeSliceCount = cleanVals.filter(v => v > 0).length;
  const legendH = 52;
  const cx = w / 2;
  const cy = (h - legendH) / 2 + 2;
  const radius = Math.max(40, Math.min(w - 24, h - legendH - 12) * 0.44);
  const innerR = radius * 0.64;
  _donutHitboxes = [];

  if (total <= 0) {
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  } else {
    let angle = -Math.PI / 2;
    for (let i = 0; i < cleanVals.length; i++) {
      const v = cleanVals[i];
      if (v <= 0) continue;
      const slice = (v / total) * Math.PI * 2;
      const key = keys[i];
      const isSel = _selectedMetricKey === key;
      const isHov = _hoveredMetricKey === key;
      const sliceR = isSel || isHov ? radius + 4 : radius;

      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, sliceR, angle, angle + slice);
      ctx.closePath();
      ctx.fill();
      if (activeSliceCount > 1 || isSel) {
        ctx.strokeStyle = isSel ? '#111827' : '#ffffff';
        ctx.lineWidth = isSel ? 2.5 : 2.5;
        ctx.stroke();
      }
      _donutHitboxes.push({ key, cx, cy, innerR, outerR: radius + 6, startAngle: angle, endAngle: angle + slice });
      angle += slice;
    }
  }

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (total > 0) {
    ctx.fillStyle = '#111827';
    ctx.font = `700 15px ${fontSans}`;
    ctx.fillText(`%${Math.round(cleanVals[0] || 0)}/${Math.round(cleanVals[1] || 0)}`, cx, cy - 6);
    ctx.fillStyle = '#6b7280';
    ctx.font = `600 10.5px ${fontSans}`;
    ctx.fillText('Kaba / Kesif', cx, cy + 11);
  } else {
    ctx.fillStyle = '#6b7280';
    ctx.font = `700 12px ${fontSans}`;
    ctx.fillText('Veri Yok', cx, cy);
  }

  const legY = h - 22;
  const itemW = w / Math.max(1, labels.length);
  for (let i = 0; i < labels.length; i++) {
    const lx = i * itemW + itemW / 2;
    const lbl = labels[i];
    ctx.font = `600 10.5px ${fontSans}`;
    const tw = ctx.measureText(lbl).width;
    const sw = 8;
    const gap = 5;
    const startX = lx - (sw + gap + tw) / 2;
    const sy = legY - 13;
    const sr = 2;

    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.moveTo(startX + sr, sy);
    ctx.lineTo(startX + sw - sr, sy);
    ctx.quadraticCurveTo(startX + sw, sy, startX + sw, sy + sr);
    ctx.lineTo(startX + sw, sy + sw - sr);
    ctx.quadraticCurveTo(startX + sw, sy + sw, startX + sw - sr, sy + sw);
    ctx.lineTo(startX + sr, sy + sw);
    ctx.quadraticCurveTo(startX, sy + sw, startX, sy + sw - sr);
    ctx.lineTo(startX, sy + sr);
    ctx.quadraticCurveTo(startX, sy, startX + sr, sy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#6b7280';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, startX + sw + gap, sy + sw / 2 + 0.5);

    ctx.fillStyle = '#111827';
    ctx.font = `700 11.5px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(`%${fmt(cleanVals[i] || 0, 1)}`, lx, legY + 7);
  }
}

let _lastChartData = null;
function updateCharts(req, sup) {
  const st = evalTierStatuses(req, sup, state.animal.type);
  const pct = (v, r) => r > 0 ? Math.round((v / r) * 100) : 0;
  const isDry = state.animal.type === 'dry';
  const dcadPct = sup.dm > 0.01
    ? (isDry ? Math.max(10, Math.min(180, Math.round(((150 - sup.dcad) / 300) * 100))) : Math.max(0, Math.round((sup.dcad / 300) * 100)))
    : 0;
  const barItems = [
    { key: 'dmi', label: 'DMI', pctVal: pct(sup.dm, req.dmiReq), valText: `%${pct(sup.dm, req.dmiReq)}`, cls: st.dmSt.cls },
    { key: 'nel', label: 'NEl', pctVal: pct(sup.nel, req.nelReq), valText: `%${pct(sup.nel, req.nelReq)}`, cls: st.nelSt.cls },
    { key: 'mp', label: 'MP', pctVal: pct(sup.mp, req.mpReq), valText: `%${pct(sup.mp, req.mpReq)}`, cls: st.mpSt.cls },
    { key: 'forageNdf', label: 'Kaba NDF', pctVal: pct(sup.forageNdfPct, req.forageNdfMin), valText: `%${fmt(sup.forageNdfPct, 1)}`, cls: st.fNdfSt.cls },
    { key: 'nfc', label: 'NFC', pctVal: pct(sup.nfcPct, req.nfcMax), valText: `%${fmt(sup.nfcPct, 1)}`, cls: st.nfcSt.cls },
    { key: 'ca', label: 'Ca', pctVal: pct(sup.ca, req.caReq), valText: `%${pct(sup.ca, req.caReq)}`, cls: st.caSt.cls },
    { key: 'p', label: 'P', pctVal: pct(sup.p, req.pReq), valText: `%${pct(sup.p, req.pReq)}`, cls: st.pSt.cls },
    { key: 'ee', label: 'EE Yağ', pctVal: pct(sup.eePct, req.eeMax), valText: `%${fmt(sup.eePct, 1)}`, cls: st.eeSt.cls },
    { key: 'dcad', label: 'DCAD', pctVal: dcadPct, valText: `${sup.dcad >= 0 ? '+' : ''}${fmt(sup.dcad, 0)}`, cls: st.dcadSt.cls }
  ];

  if (!_selectedMetricKey) {
    const firstIssue = barItems.find(x => x.cls === 'status-low') || barItems.find(x => x.cls === 'status-high');
    _selectedMetricKey = firstIssue ? firstIssue.key : 'dmi';
  }

  const structData = [Number(sup.foragePct.toFixed(1)), Number(sup.concPct.toFixed(1)), Number(sup.minPct.toFixed(1))];
  const structColors = ['#1e3a5f', '#64748b', '#cbd5e1'];
  const structKeys = ['struct_forage', 'struct_conc', 'struct_min'];
  _lastChartData = { req, sup, barItems, structData, structColors, structKeys };

  const c1 = document.getElementById('chart-adequacy');
  const c2 = document.getElementById('chart-structure');
  drawBarChart(c1, barItems);
  drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], structData, structColors, structKeys);
  renderChartInsight(req, sup);
  chartAdeq = { resize: () => c1 && _lastChartData && drawBarChart(c1, _lastChartData.barItems) };
  chartStruct = { resize: () => c2 && _lastChartData && drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], _lastChartData.structData, _lastChartData.structColors, _lastChartData.structKeys) };
}

function getBarHitAt(canvas, clientX, clientY) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  return _barHitboxes.find(b => x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2) || null;
}

function getDonutHitAt(canvas, clientX, clientY) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  for (const h of _donutHitboxes) {
    const dx = x - h.cx;
    const dy = y - h.cy;
    const dist = Math.hypot(dx, dy);
    if (dist < h.innerR || dist > h.outerR) continue;
    let ang = Math.atan2(dy, dx);
    if (ang < -Math.PI / 2) ang += Math.PI * 2;
    if (ang >= h.startAngle && ang <= h.endAngle) return h;
  }
  return null;
}

(function bindInteractiveCharts() {
  const c1 = document.getElementById('chart-adequacy');
  const c2 = document.getElementById('chart-structure');
  if (c1) {
    c1.addEventListener('mousemove', e => {
      const hit = getBarHitAt(c1, e.clientX, e.clientY);
      const next = hit ? hit.key : null;
      c1.style.cursor = next ? 'pointer' : 'default';
      if (next !== _hoveredMetricKey) {
        _hoveredMetricKey = next;
        _lastChartData && drawBarChart(c1, _lastChartData.barItems);
      }
    });
    c1.addEventListener('mouseleave', () => {
      _hoveredMetricKey = null;
      c1.style.cursor = 'default';
      _lastChartData && drawBarChart(c1, _lastChartData.barItems);
    });
    c1.addEventListener('click', e => {
      const hit = getBarHitAt(c1, e.clientX, e.clientY);
      if (hit && _lastChartData) {
        _selectedMetricKey = hit.key;
        drawBarChart(c1, _lastChartData.barItems);
        drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], _lastChartData.structData, _lastChartData.structColors, _lastChartData.structKeys);
        renderChartInsight(_lastChartData.req, _lastChartData.sup);
      }
    });
  }
  if (c2) {
    c2.addEventListener('mousemove', e => {
      const hit = getDonutHitAt(c2, e.clientX, e.clientY);
      const next = hit ? hit.key : null;
      c2.style.cursor = next ? 'pointer' : 'default';
      if (next !== _hoveredMetricKey) {
        _hoveredMetricKey = next;
        _lastChartData && drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], _lastChartData.structData, _lastChartData.structColors, _lastChartData.structKeys);
      }
    });
    c2.addEventListener('mouseleave', () => {
      _hoveredMetricKey = null;
      c2.style.cursor = 'default';
      _lastChartData && drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], _lastChartData.structData, _lastChartData.structColors, _lastChartData.structKeys);
    });
    c2.addEventListener('click', e => {
      const hit = getDonutHitAt(c2, e.clientX, e.clientY);
      if (hit && _lastChartData) {
        _selectedMetricKey = hit.key;
        drawBarChart(c1, _lastChartData.barItems);
        drawDoughnutChart(c2, ['Kaba', 'Kesif', 'Min.'], _lastChartData.structData, _lastChartData.structColors, _lastChartData.structKeys);
        renderChartInsight(_lastChartData.req, _lastChartData.sup);
      }
    });
  }
})();

window.addEventListener('resize', () => {
  if (state.activeTab === 'summary') { chartAdeq && chartAdeq.resize(); chartStruct && chartStruct.resize(); }
});

// Lab Analysis Modal
let _activeLabFeedId = null;
function updateLabDcadPreview() {
  const na = numOr(document.getElementById('lab-na').value, 0);
  const k = numOr(document.getElementById('lab-k').value, 0);
  const cl = numOr(document.getElementById('lab-cl').value, 0);
  const s = numOr(document.getElementById('lab-s').value, 0);
  const dcad = 435 * na + 256 * k - 282 * cl - 624 * s;
  const el = document.getElementById('lab-dcad-preview');
  if (el) el.textContent = `${dcad >= 0 ? '+' : ''}${fmt(dcad, 0)} mEq/kg KM`;
}
function openLabModal(feedId) {
  const f = state.feeds.find(x => x.id === feedId);
  if (!f) return;
  _activeLabFeedId = f.id;
  const def = getDefaultLabValues(f);
  const isBase = BASE_FEED_IDS.has(f.id);
  const inRationKg = state.items.filter(it => it.feedId === f.id).reduce((s, it) => s + Math.max(0, Number(it.kg) || 0), 0);
  document.getElementById('lab-feed-name').textContent = f.name;
  document.getElementById('lab-feed-meta').textContent = `${CAT_MAP[f.cat] || (f.isForage ? 'Kaba Yem' : 'Kesif Yem')} · KM %${fmt(f.dm, 0)} · HP %${fmt(f.cp, 1)} · NDF %${fmt(f.ndf, 1)}${isBase ? ' · Standart Veri Tabanı' : ' · Özel Yem'}`;
  document.getElementById('lab-edited-pill').classList.toggle('hidden', !isLabEdited(f.id));
  const inRationPill = document.getElementById('lab-in-ration-pill');
  inRationPill.classList.toggle('hidden', inRationKg <= 0);
  if (inRationKg > 0) inRationPill.textContent = `Rasyonda: ${fmt(inRationKg, 2)} kg/gün`;

  const srcLabel = (s) => s === 'exact' ? 'Referans' : 'Kategori ort.';
  for (const k of LAB_KEYS) {
    const inp = document.getElementById('lab-' + k);
    const defEl = document.getElementById('lab-' + k + '-def');
    const lim = LAB_LIMITS[k];
    if (inp) inp.value = Number.isFinite(Number(f[k])) ? Number(f[k]) : def.vals[k];
    if (defEl) {
      const srcKey = k === 'ee' ? 'ee' : (k === 'ndfd' ? 'ndfd' : 'elect');
      const edited = Boolean(state.userLabOverrides && state.userLabOverrides[f.id] && state.userLabOverrides[f.id][k]);
      defEl.textContent = `Varsayılan: ${fmt(def.vals[k], lim.dec)} % (${srcLabel(def.src[srcKey])})${edited ? ' · Düzenlendi' : ''}`;
      defEl.className = `text-[10px] tabular-nums ${edited ? 'text-[#4f46e5] font-semibold' : 'text-slate-500'}`;
    }
  }
  document.getElementById('btn-reset-lab').classList.toggle('hidden', !isBase && !isLabEdited(f.id));
  document.getElementById('btn-reset-lab').disabled = !isLabEdited(f.id);
  document.getElementById('btn-reset-lab').classList.toggle('opacity-50', !isLabEdited(f.id));
  updateLabDcadPreview();
  document.getElementById('lab-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('lab-ee').focus(), 40);
}
function closeLabModal() {
  _activeLabFeedId = null;
  document.getElementById('lab-modal').classList.add('hidden');
}

// Export Engine (PDF Print, CSV, and Multi-Sheet Excel .xls)
const TYPE_LABELS = { lactating: 'Sağmal İnek', dry: 'Kuruda İnek', heifer: 'Gebe Düve' };
const STRESS_LABELS = { none: 'Yok', mild: 'Hafif', moderate: 'Orta', severe: 'Ağır' };
const COAT_LABELS = { clean: 'Temiz / Kuru', mud_lower: 'Çamurlu (alt kısım)', mud_wet: 'Çamurlu ve nemli', wet_matted: 'Islak / Keçeleşmiş' };

const downloadTextBlob = (filename, content, mimeType) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const csvCell = (val, dec = 2) => {
  const str = typeof val === 'number'
    ? (Number.isFinite(val) ? val.toFixed(dec).replace('.', ',') : '')
    : csvSafeText(val);
  return /[;"\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
};

function buildExportData() {
  const { req, sup } = calc();
  const a = state.animal;
  const br = BREEDS[a.breed] || BREEDS.holstein;
  const isLact = a.type === 'lactating';
  const heads = req.headCount || 1;
  const now = new Date();
  const dateIso = now.toISOString().slice(0, 10);
  const dateTr = now.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

  const feedRows = state.items.filter(it => it.active !== false).map(it => {
    const f = getFeed(it.feedId);
    const kg = Math.max(0, Number(it.kg) || 0);
    const dmPct = Number(f.dm) || 0;
    const dmKg = kg * (dmPct / 100);
    const sharePct = sup.dm > 0 ? (dmKg / sup.dm) * 100 : 0;
    const price = Number(f.price) || 0;
    const freight = Number(f.freight) || 0;
    const dayFeedCost1 = kg * price;
    const dayFreightCost1 = kg * freight;
    const dayCost1 = dayFeedCost1 + dayFreightCost1;
    const grpDayKg = kg * heads;
    const grpMonthKg = grpDayKg * 30;
    const grpDayCost = dayCost1 * heads;
    const grpMonthCost = grpDayCost * 30;
    return {
      id: f.id,
      name: f.name,
      classLabel: feedTag(f).txt,
      catLabel: CAT_MAP[f.cat] || feedTag(f).txt,
      labEdited: isLabEdited(f.id),
      dmPct,
      kgHead: kg,
      dmHead: dmKg,
      sharePct,
      grpDayKg,
      grpMonthKg,
      grpMonthTon: grpMonthKg / 1000,
      price,
      freight,
      dayCostHead: dayCost1,
      grpDayFeedCost: dayFeedCost1 * heads,
      grpDayFreightCost: dayFreightCost1 * heads,
      grpDayCost,
      grpMonthCost
    };
  });

  const balanceRows = buildBalanceRows(req, sup, state.animal.type).map(([name, unit, r, v, dec, st]) => ({
    name, unit, reqVal: r, supVal: v, diff: v - r, pct: r > 0 ? Math.round((v / r) * 100) : 0, dec, status: st.text, cls: st.cls
  }));
  const notes = getAnalyticalNotes(req, sup, isLact);

  const labRows = state.feeds
    .filter(f => isLabEdited(f.id))
    .map(f => {
      const flags = state.userLabOverrides[f.id] || {};
      const def = getDefaultLabValues(f);
      const dcad = 435 * numOr(f.na, 0) + 256 * numOr(f.k, 0) - 282 * numOr(f.cl, 0) - 624 * numOr(f.s, 0);
      return {
        id: f.id,
        name: f.name,
        inRation: state.items.some(it => it.feedId === f.id && (Number(it.kg) || 0) > 0),
        editedKeys: Object.keys(flags).filter(k => flags[k]).map(k => k.toUpperCase()).join(', '),
        ee: numOr(f.ee, def.vals.ee),
        ndfd: numOr(f.ndfd, def.vals.ndfd),
        na: numOr(f.na, def.vals.na),
        k: numOr(f.k, def.vals.k),
        cl: numOr(f.cl, def.vals.cl),
        s: numOr(f.s, def.vals.s),
        dcad
      };
    });

  const totals = {
    kgHead: sup.asFed,
    dmHead: sup.dm,
    grpDayKg: sup.asFed * heads,
    grpMonthKg: sup.asFed * heads * 30,
    grpMonthTon: (sup.asFed * heads * 30) / 1000,
    dayCostHead: sup.cost,
    grpDayFeedCost: sup.feedCost * heads,
    grpDayFreightCost: sup.freightCost * heads,
    grpDayCost: sup.cost * heads,
    grpMonthCost: sup.cost * heads * 30,
    costPerDm: sup.dm > 0 ? sup.cost / sup.dm : 0,
    costPerMilk: (isLact && Number(a.milk) > 0) ? sup.cost / Number(a.milk) : 0,
    econ: sup.econ || {}
  };

  const bcsExportText = (!totals.econ.bcsDays || totals.econ.bcsDirection === 'stable')
    ? 'Dengeli'
    : `${totals.econ.bcsDirection === 'gain' ? '+1' : '-1'} BCS / ${totals.econ.bcsDays} gün`;

  const animalSummary = [
    ['Tip', TYPE_LABELS[a.type] || a.type],
    ['Irk', br.label],
    ['Canlı Ağırlık', `${fmt(numOr(a.bw, br.bw), 0)} kg`],
    ['Yaş / Laktasyon No', `${fmt(numOr(a.age, 54), 0)} ay / ${a.lactNo || 3}. lakt.`],
    ['Sağım Günü (DIM) / Gebelik', `${fmt(numOr(a.dim, 0), 0)} gün / ${fmt(numOr(a.preg, 0), 0)} gün`],
    ['Kondisyon Puanı (BCS)', fmt(numOr(a.bcs, 3), 2)],
    ['Süt Verimi (Baz / Hedef)', isLact ? `${fmt(numOr(a.milk, 0), 1)} / ${fmt(req.targetMilk, 1)} kg/gün` : '0 kg/gün (Süt dışı)'],
    ['Süt Satış Fiyatı', `${fmt(totals.econ.milkPrice ?? 19, 2)} ₺/L`],
    ['Süt İçeriği (Y / P / L)', `%${fmt(numOr(a.fat, br.fat), 1)} / %${fmt(numOr(a.prot, br.prot), 1)} / %${fmt(numOr(a.lac, br.lac), 1)}`],
    ['Grup Büyüklüğü', `${heads} baş`],
    ['Güvenlik Payı (Lead Factor)', `%${fmt(req.leadFactor, 0)}`],
    ['Ortam / Sıcaklık Stresi', `${fmt(numOr(a.temp, 20), 0)} °C · ${STRESS_LABELS[a.stress] || 'Yok'}${a.nightCooling ? ' (Gece serinletme)' : ''}`],
    ['Deri / Otlama', `${COAT_LABELS[a.coatCond] || 'Temiz'}${a.grazing ? ` · Mera (${numOr(a.grazeDist, 0)}m × ${numOr(a.grazeTrips, 0)} tur)` : ' · Ahır içi'}`]
  ];

  return { req, sup, isLact, heads, dateIso, dateTr, feedRows, balanceRows, notes, labRows, totals, bcsExportText, animalSummary };
}

function buildPrintReport() {
  const container = document.getElementById('print-report');
  if (!container) return;
  const d = buildExportData();
  const prBadgeCls = (cls) => cls === 'status-ok' ? 'pr-ok' : (cls === 'status-low' ? 'pr-low' : 'pr-high');
  const labSection = d.labRows.length > 0 ? `
    <div class="pr-section">
      <h2 class="pr-h2">Düzenlenmiş Laboratuvar Analizleri (${d.labRows.length} Yem)</h2>
      <table class="pr-table">
        <thead>
          <tr>
            <th>Yem Adı</th>
            <th>Düzenlenen Alanlar</th>
            <th class="num">EE %</th>
            <th class="num">NDFD %</th>
            <th class="num">Na %</th>
            <th class="num">K %</th>
            <th class="num">Cl %</th>
            <th class="num">S %</th>
            <th class="num">DCAD</th>
          </tr>
        </thead>
        <tbody>
          ${d.labRows.map(r => `<tr>
            <td>${esc(r.name)}${r.inRation ? ' ★' : ''}</td>
            <td>${esc(r.editedKeys)}</td>
            <td class="num">${fmt(r.ee, 1)}</td>
            <td class="num">${fmt(r.ndfd, 1)}</td>
            <td class="num">${fmt(r.na, 2)}</td>
            <td class="num">${fmt(r.k, 2)}</td>
            <td class="num">${fmt(r.cl, 2)}</td>
            <td class="num">${fmt(r.s, 2)}</td>
            <td class="num">${fmt(r.dcad, 0)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>` : '';

  container.innerHTML = `
    <div class="pr-header">
      <div>
        <h1 class="pr-title">Süt Sığırı Rasyon Özeti ve Grup Yem Listesi</h1>
        <p class="pr-sub">NASEM (2021) Temelli Besin Madde Gereksinim, Denge ve Maliyet Raporu</p>
      </div>
      <div class="pr-meta">
        <div><strong>Tarih:</strong> ${esc(d.dateTr)}</div>
        <div><strong>Grup:</strong> ${d.heads} baş · <strong>Dönem:</strong> ${esc(TYPE_LABELS[state.animal.type] || state.animal.type)}</div>
        <div><strong>Durum:</strong> ${d.notes.length === 0 ? 'Dengeli (Optimal)' : `${d.notes.length} Parametre İncelenmeli`}</div>
      </div>
    </div>

    <div class="pr-section">
      <h2 class="pr-h2">1. Hayvan, Grup ve Ortam Profili</h2>
      <div class="pr-grid">
        ${d.animalSummary.map(([k, v]) => `<div class="pr-kv"><div class="pr-kv-k">${esc(k)}</div><div class="pr-kv-v">${esc(v)}</div></div>`).join('')}
      </div>
    </div>

    <div class="pr-section">
      <h2 class="pr-h2">2. Özet Göstergeler ve Grup Maliyeti</h2>
      <div class="pr-grid-5">
        <div class="pr-kv"><div class="pr-kv-k">KM Tüketimi (DMI)</div><div class="pr-kv-v">${fmt(d.sup.dm, 2)} kg/gün</div><div class="pr-kv-s">Hedef: ${fmt(d.req.dmiReq, 2)} kg${d.isLact ? ` · Doluluk: ${fmt(d.req.dmiFill, 2)}` : ''}</div></div>
        <div class="pr-kv"><div class="pr-kv-k">NEl Arzı / Hedef</div><div class="pr-kv-v">${fmt(d.sup.nel, 2)} / ${fmt(d.req.nelReq, 2)}</div><div class="pr-kv-s">Desteklenen süt: ${d.isLact ? fmt(d.sup.milkFromNel, 1) + ' kg' : '—'}</div></div>
        <div class="pr-kv"><div class="pr-kv-k">MP Arzı / Hedef</div><div class="pr-kv-v">${fmt(d.sup.mp, 0)} / ${fmt(d.req.mpReq, 0)} g</div><div class="pr-kv-s">Desteklenen süt: ${d.isLact ? fmt(d.sup.milkFromMp, 1) + ' kg' : '—'}</div></div>
        <div class="pr-kv"><div class="pr-kv-k">Günlük Grup Maliyeti (${d.heads} baş)</div><div class="pr-kv-v">${fmt(d.totals.grpDayCost, 2)} ₺</div><div class="pr-kv-s">Yem: ${fmt(d.totals.grpDayFeedCost, 0)} ₺ · Nakl: ${fmt(d.totals.grpDayFreightCost, 0)} ₺</div></div>
        <div class="pr-kv"><div class="pr-kv-k">Aylık Grup Maliyeti (30g)</div><div class="pr-kv-v">${fmt(d.totals.grpMonthCost, 0)} ₺</div><div class="pr-kv-s">1 baş: ${fmt(d.totals.dayCostHead, 2)} ₺/g · KM: ${fmt(d.totals.costPerDm, 2)} ₺</div></div>
      </div>
      <div style="margin-top:4px;font-size:8px;color:#334155;">
        <strong>Kaba / Kesif (% KM):</strong> %${fmt(d.sup.foragePct, 1)} / %${fmt(d.sup.concPct, 1)} &nbsp;|&nbsp;
        <strong>Diyet HP:</strong> %${fmt(d.sup.cpPct, 2)} KM &nbsp;|&nbsp;
        <strong>Enerji Yoğunluğu:</strong> ${fmt(d.sup.nelDensity, 2)} Mcal/kg KM &nbsp;|&nbsp;
        <strong>₺/L Süt:</strong> ${d.totals.costPerMilk > 0 ? fmt(d.totals.costPerMilk, 2) + ' ₺' : '—'} &nbsp;|&nbsp;
        <strong>IOFC (Elde Kalan):</strong> ${d.isLact && d.totals.econ.actualMilk > 0 ? `${d.totals.econ.iofcHead >= 0 ? '+' : ''}${fmt(d.totals.econ.iofcHead, 2)} ₺/baş/g · Aylık Grup: ${fmt(d.totals.econ.iofcGroupMonth, 0)} ₺` : '—'} &nbsp;|&nbsp;
        <strong>Başa Baş Süt:</strong> ${d.isLact && d.totals.econ.milkPrice > 0 ? `${fmt(d.totals.econ.breakEvenMilk, 1)} L/gün (Pay: %${fmt(d.totals.econ.feedCostSharePct, 1)})` : '—'} &nbsp;|&nbsp;
        <strong>BCS Tahmini:</strong> ${esc(d.bcsExportText)} &nbsp;|&nbsp;
        <strong>Toplam Günlük TMR:</strong> ${fmt(d.totals.grpDayKg, 1)} kg/gün &nbsp;|&nbsp;
        <strong>Aylık TMR:</strong> ${fmt(d.totals.grpMonthTon, 2)} ton/30 gün
      </div>
    </div>

    <div class="pr-section-table">
      <h2 class="pr-h2">3. Grup Günlük ve Aylık (30 Gün) Yem Listesi / TMR Tartım Tablosu</h2>
      <table class="pr-table">
        <thead>
          <tr>
            <th>Sınıf</th>
            <th>Yem Maddesi</th>
            <th class="num">KM %</th>
            <th class="num">HB/baş (kg)</th>
            <th class="num">KM/baş (kg)</th>
            <th class="num">Pay (%KM)</th>
            <th class="num">Grup/gün (kg)</th>
            <th class="num">Grup/30g (kg)</th>
            <th class="num">Grup/30g (ton)</th>
            <th class="num">Fiyat (₺/kg)</th>
            <th class="num">Nakl. (₺/kg)</th>
            <th class="num">Tutar/gün (₺)</th>
            <th class="num">Tutar/30g (₺)</th>
          </tr>
        </thead>
        <tbody>
          ${d.feedRows.map(r => `<tr>
            <td>${esc(r.classLabel)}</td>
            <td>${esc(r.name)}${r.labEdited ? ' [Lab]' : ''}</td>
            <td class="num">${fmt(r.dmPct, 0)}</td>
            <td class="num">${fmt(r.kgHead, 2)}</td>
            <td class="num">${fmt(r.dmHead, 2)}</td>
            <td class="num">%${fmt(r.sharePct, 1)}</td>
            <td class="num"><strong>${fmt(r.grpDayKg, 1)}</strong></td>
            <td class="num">${fmt(r.grpMonthKg, 0)}</td>
            <td class="num">${fmt(r.grpMonthTon, 3)}</td>
            <td class="num">${fmt(r.price, 2)}</td>
            <td class="num">${fmt(r.freight, 2)}</td>
            <td class="num">${fmt(r.grpDayCost, 2)}</td>
            <td class="num">${fmt(r.grpMonthCost, 0)}</td>
          </tr>`).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3">TOPLAM (${d.heads} baş)</td>
            <td class="num">${fmt(d.totals.kgHead, 2)}</td>
            <td class="num">${fmt(d.totals.dmHead, 2)}</td>
            <td class="num">%100,0</td>
            <td class="num">${fmt(d.totals.grpDayKg, 1)}</td>
            <td class="num">${fmt(d.totals.grpMonthKg, 0)}</td>
            <td class="num">${fmt(d.totals.grpMonthTon, 3)}</td>
            <td class="num">—</td>
            <td class="num">${fmt(d.totals.grpDayFreightCost, 0)} ₺</td>
            <td class="num">${fmt(d.totals.grpDayCost, 2)}</td>
            <td class="num">${fmt(d.totals.grpMonthCost, 0)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <div class="pr-section-table">
      <h2 class="pr-h2">4. Besin Madde Gereksinim ve Denge Tablosu</h2>
      <table class="pr-table">
        <thead>
          <tr>
            <th>Parametre</th>
            <th class="num">Birim</th>
            <th class="num">Gereksinim / Sınır</th>
            <th class="num">Rasyon Arzı</th>
            <th class="num">Fark</th>
            <th class="num">Karşılama (%)</th>
            <th class="ctr">Değerlendirme</th>
          </tr>
        </thead>
        <tbody>
          ${d.balanceRows.map(r => `<tr>
            <td>${esc(r.name)}</td>
            <td class="num">${esc(r.unit)}</td>
            <td class="num">${fmt(r.reqVal, r.dec)}</td>
            <td class="num"><strong>${fmt(r.supVal, r.dec)}</strong></td>
            <td class="num">${r.diff >= 0 ? '+' : ''}${fmt(r.diff, r.dec)}</td>
            <td class="num">%${r.pct}</td>
            <td class="ctr"><span class="pr-badge ${prBadgeCls(r.cls)}">${esc(r.status)}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="pr-section">
      <h2 class="pr-h2">5. Analitik Değerlendirme Notları</h2>
      <div class="pr-notes">
        ${d.notes.length === 0
          ? '<div>Tüm temel enerji (NEl), metabolize protein (MP), yapısal lif (NDF) ve makro mineral (Ca, P) kısıtları NASEM (2021) referans aralıkları içerisindedir.</div>'
          : `<ul>${d.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`}
      </div>
    </div>

    ${labSection}

    <div class="pr-footer">
      <span>NASEM (2021) temel denklemleri kullanılarak üretilmiştir; bağımsız karar destek ve eğitim raporudur.</span>
      <span>Oluşturulma: ${esc(d.dateTr)}</span>
    </div>
  `;
}

function exportRationCsv() {
  const d = buildExportData();
  const lines = [];
  const row = (...cells) => lines.push(cells.join(';'));

  row(csvCell('SÜT SIĞIRI RASYON ÖZETİ VE GRUP YEM LİSTESİ (NASEM 2021)'));
  row(csvCell('Oluşturulma Tarihi'), csvCell(d.dateTr));
  row(csvCell('Grup Büyüklüğü (baş)'), csvCell(d.heads, 0));
  row();

  row(csvCell('1. HAYVAN, GRUP VE ORTAM BİLGİLERİ'));
  row(csvCell('Parametre'), csvCell('Değer'));
  for (const [k, v] of d.animalSummary) row(csvCell(k), csvCell(v));
  row();

  row(csvCell('2. ÖZET PERFORMANS VE MALİYET'));
  row(csvCell('Gösterge'), csvCell('Değer'), csvCell('Birim'));
  row(csvCell('KM Tüketimi (DMI) Arz'), csvCell(d.sup.dm, 2), csvCell('kg/gün'));
  row(csvCell('KM Tüketimi (DMI) Hedef'), csvCell(d.req.dmiReq, 2), csvCell('kg/gün'));
  if (d.isLact) row(csvCell('Fiziksel Doluluk DMI (Eq. 2-2)'), csvCell(d.req.dmiFill, 2), csvCell('kg/gün'));
  row(csvCell('NEl Arzı / Hedef'), csvCell(`${fmt(d.sup.nel, 2)} / ${fmt(d.req.nelReq, 2)}`), csvCell('Mcal/gün'));
  row(csvCell('MP Arzı / Hedef'), csvCell(`${fmt(d.sup.mp, 0)} / ${fmt(d.req.mpReq, 0)}`), csvCell('g/gün'));
  if (d.isLact) {
    row(csvCell('NEl Destekli Süt'), csvCell(d.sup.milkFromNel, 1), csvCell('kg/gün'));
    row(csvCell('MP Destekli Süt'), csvCell(d.sup.milkFromMp, 1), csvCell('kg/gün'));
  }
  row(csvCell('Kaba / Kesif Oranı'), csvCell(`%${fmt(d.sup.foragePct, 1)} / %${fmt(d.sup.concPct, 1)}`), csvCell('% KM'));
  row(csvCell('Diyet HP'), csvCell(d.sup.cpPct, 2), csvCell('% KM'));
  row(csvCell('Enerji Yoğunluğu'), csvCell(d.sup.nelDensity, 2), csvCell('Mcal/kg KM'));
  row(csvCell('Günlük 1 Baş Maliyet'), csvCell(d.totals.dayCostHead, 2), csvCell('TL/baş/gün'));
  row(csvCell('Günlük Grup Yem Maliyeti'), csvCell(d.totals.grpDayFeedCost, 2), csvCell('TL/gün'));
  row(csvCell('Günlük Grup Nakliye Maliyeti'), csvCell(d.totals.grpDayFreightCost, 2), csvCell('TL/gün'));
  row(csvCell('Günlük Grup Toplam Maliyet'), csvCell(d.totals.grpDayCost, 2), csvCell('TL/gün'));
  row(csvCell('Aylık Grup Toplam Maliyet (30 gün)'), csvCell(d.totals.grpMonthCost, 2), csvCell('TL/ay'));
  row(csvCell('KM Başına Maliyet'), csvCell(d.totals.costPerDm, 2), csvCell('TL/kg KM'));
  if (d.totals.costPerMilk > 0) row(csvCell('Süt Başına Maliyet'), csvCell(d.totals.costPerMilk, 2), csvCell('TL/L süt'));
  if (d.isLact && d.totals.econ.actualMilk > 0) {
    row(csvCell('Elde Kalan IOFC (1 Baş/Gün)'), csvCell(d.totals.econ.iofcHead, 2), csvCell('TL/baş/gün'));
    row(csvCell(`Elde Kalan IOFC (Grup 30 Gün)`), csvCell(d.totals.econ.iofcGroupMonth, 2), csvCell('TL/ay'));
    if (d.totals.econ.milkPrice > 0) {
      row(csvCell('Başa Baş Süt Verimi'), csvCell(d.totals.econ.breakEvenMilk, 2), csvCell('L/gün'));
      row(csvCell('Yem Maliyeti / Süt Geliri Payı'), csvCell(d.totals.econ.feedCostSharePct, 1), csvCell('%'));
    }
  }
  row(csvCell('Kondisyon (BCS) Değişim Tahmini'), csvCell(d.bcsExportText), csvCell('gün/1 BCS'));
  row();

  row(csvCell(`3. GRUP GÜNLÜK VE AYLIK (30 GÜN) YEM LİSTESİ (${d.heads} BAŞ)`));
  row(
    csvCell('Sınıf'), csvCell('Kategori'), csvCell('Yem Maddesi'), csvCell('Lab Analizi'),
    csvCell('KM (%)'), csvCell('HB/baş (kg/gün)'), csvCell('KM/baş (kg/gün)'), csvCell('Pay (% KM)'),
    csvCell('Grup Günlük (kg/gün)'), csvCell('Grup Aylık 30g (kg/ay)'), csvCell('Grup Aylık 30g (ton/ay)'),
    csvCell('Birim Fiyat (TL/kg)'), csvCell('Nakliye (TL/kg)'), csvCell('1 Baş Tutar (TL/gün)'),
    csvCell('Grup Günlük Tutar (TL/gün)'), csvCell('Grup Aylık 30g Tutar (TL/ay)')
  );
  for (const r of d.feedRows) {
    row(
      csvCell(r.classLabel), csvCell(r.catLabel), csvCell(r.name), csvCell(r.labEdited ? 'Evet' : 'Hayır'),
      csvCell(r.dmPct, 1), csvCell(r.kgHead, 2), csvCell(r.dmHead, 2), csvCell(r.sharePct, 1),
      csvCell(r.grpDayKg, 2), csvCell(r.grpMonthKg, 1), csvCell(r.grpMonthTon, 3),
      csvCell(r.price, 2), csvCell(r.freight, 2), csvCell(r.dayCostHead, 2),
      csvCell(r.grpDayCost, 2), csvCell(r.grpMonthCost, 2)
    );
  }
  row(
    csvCell('TOPLAM'), csvCell(''), csvCell(`${d.heads} Baş`), csvCell(''),
    csvCell(''), csvCell(d.totals.kgHead, 2), csvCell(d.totals.dmHead, 2), csvCell(100, 1),
    csvCell(d.totals.grpDayKg, 2), csvCell(d.totals.grpMonthKg, 1), csvCell(d.totals.grpMonthTon, 3),
    csvCell(''), csvCell(d.totals.grpDayFreightCost, 2), csvCell(d.totals.dayCostHead, 2),
    csvCell(d.totals.grpDayCost, 2), csvCell(d.totals.grpMonthCost, 2)
  );
  row();

  row(csvCell('4. BESİN MADDE GEREKSİNİM VE DENGE TABLOSU'));
  row(csvCell('Parametre'), csvCell('Birim'), csvCell('Gereksinim / Sınır'), csvCell('Rasyon Arzı'), csvCell('Fark'), csvCell('Karşılama (%)'), csvCell('Değerlendirme'));
  for (const r of d.balanceRows) {
    row(csvCell(r.name), csvCell(r.unit), csvCell(r.reqVal, r.dec), csvCell(r.supVal, r.dec), csvCell(r.diff, r.dec), csvCell(r.pct, 0), csvCell(r.status));
  }
  row();

  row(csvCell('5. ANALİTİK DEĞERLENDİRME NOTLARI'));
  if (d.notes.length === 0) {
    row(csvCell('Tüm temel kısıtlar NASEM (2021) referans aralıkları içerisindedir.'));
  } else {
    for (const n of d.notes) row(csvCell(n));
  }

  if (d.labRows.length > 0) {
    row();
    row(csvCell('6. DÜZENLENMİŞ LABORATUVAR ANALİZLERİ (KM BAZLI)'));
    row(csvCell('Yem Maddesi'), csvCell('Rasyonda'), csvCell('Düzenlenen Alanlar'), csvCell('EE (%)'), csvCell('NDFD (%)'), csvCell('Na (%)'), csvCell('K (%)'), csvCell('Cl (%)'), csvCell('S (%)'), csvCell('DCAD (mEq/kg)'));
    for (const r of d.labRows) {
      row(csvCell(r.name), csvCell(r.inRation ? 'Evet' : 'Hayır'), csvCell(r.editedKeys), csvCell(r.ee, 1), csvCell(r.ndfd, 1), csvCell(r.na, 2), csvCell(r.k, 2), csvCell(r.cl, 2), csvCell(r.s, 2), csvCell(r.dcad, 0));
    }
  }

  const filename = `rasyon_ozeti_ve_yem_listesi_${d.dateIso}.csv`;
  downloadTextBlob(filename, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8;');
  toast(`CSV indirildi (${filename}).`);
}

function exportRationExcel() {
  const d = buildExportData();
  const sCell = (val, style = '') => {
    const st = style ? ` ss:StyleID="${style}"` : '';
    if (typeof val === 'number' && Number.isFinite(val)) {
      return `<Cell${st}><Data ss:Type="Number">${val}</Data></Cell>`;
    }
    return `<Cell${st}><Data ss:Type="String">${xmlEsc(csvSafeText(val))}</Data></Cell>`;
  };
  const sRow = (cells) => `<Row>${cells.join('')}</Row>`;
  const rNum = (n, dec) => Number((Number.isFinite(n) ? n : 0).toFixed(dec));

  const sheet1Rows = [
    sRow([sCell('SÜT SIĞIRI RASYON ÖZETİ (NASEM 2021)', 'title')]),
    sRow([sCell(`Oluşturulma: ${d.dateTr} · Grup: ${d.heads} baş`, 'sub')]),
    sRow([]),
    sRow([sCell('Hayvan / Ortam Parametresi', 'hdr'), sCell('Değer', 'hdr')]),
    ...d.animalSummary.map(([k, v]) => sRow([sCell(k, 'lbl'), sCell(v)])),
    sRow([]),
    sRow([sCell('Özet Gösterge', 'hdr'), sCell('Değer', 'hdr'), sCell('Birim', 'hdr')]),
    sRow([sCell('KM Tüketimi (DMI) Arz', 'lbl'), sCell(rNum(d.sup.dm, 2), 'num2'), sCell('kg/gün')]),
    sRow([sCell('KM Tüketimi (DMI) Hedef', 'lbl'), sCell(rNum(d.req.dmiReq, 2), 'num2'), sCell('kg/gün')]),
    ...(d.isLact ? [sRow([sCell('Fiziksel Doluluk DMI (Eq. 2-2)', 'lbl'), sCell(rNum(d.req.dmiFill, 2), 'num2'), sCell('kg/gün')])] : []),
    sRow([sCell('Günlük 1 Baş Maliyet', 'lbl'), sCell(rNum(d.totals.dayCostHead, 2), 'num2'), sCell('TL/gün')]),
    sRow([sCell(`Günlük Grup Maliyeti (${d.heads} baş)`, 'lbl'), sCell(rNum(d.totals.grpDayCost, 2), 'num2'), sCell('TL/gün')]),
    sRow([sCell(`Aylık Grup Maliyeti (30 gün)`, 'lbl'), sCell(rNum(d.totals.grpMonthCost, 2), 'num2'), sCell('TL/ay')]),
    sRow([sCell('KM Başına Maliyet', 'lbl'), sCell(rNum(d.totals.costPerDm, 2), 'num2'), sCell('TL/kg KM')]),
    ...(d.totals.costPerMilk > 0 ? [sRow([sCell('Süt Başına Maliyet', 'lbl'), sCell(rNum(d.totals.costPerMilk, 2), 'num2'), sCell('TL/L süt')])] : []),
    ...(d.isLact && d.totals.econ.actualMilk > 0 ? [
      sRow([sCell('Elde Kalan IOFC (1 Baş/Gün)', 'lbl'), sCell(rNum(d.totals.econ.iofcHead, 2), 'num2'), sCell('TL/baş/gün')]),
      sRow([sCell('Elde Kalan IOFC (Grup 30 Gün)', 'lbl'), sCell(rNum(d.totals.econ.iofcGroupMonth, 2), 'num2'), sCell('TL/ay')]),
      ...(d.totals.econ.milkPrice > 0 ? [
        sRow([sCell('Başa Baş Süt Verimi', 'lbl'), sCell(rNum(d.totals.econ.breakEvenMilk, 2), 'num2'), sCell('L/gün')]),
        sRow([sCell('Yem Maliyeti / Süt Geliri Payı', 'lbl'), sCell(rNum(d.totals.econ.feedCostSharePct, 1), 'num1'), sCell('%')])
      ] : [])
    ] : []),
    sRow([sCell('Kondisyon (BCS) Değişim Tahmini', 'lbl'), sCell(d.bcsExportText), sCell('gün/1 BCS')]),
    sRow([]),
    sRow([sCell('Besin Madde Parametresi', 'hdr'), sCell('Birim', 'hdr'), sCell('Gereksinim / Sınır', 'hdr'), sCell('Rasyon Arzı', 'hdr'), sCell('Fark', 'hdr'), sCell('Karşılama (%)', 'hdr'), sCell('Değerlendirme', 'hdr')]),
    ...d.balanceRows.map(r => sRow([
      sCell(r.name, 'lbl'), sCell(r.unit), sCell(rNum(r.reqVal, r.dec), r.dec === 0 ? 'num0' : 'num2'),
      sCell(rNum(r.supVal, r.dec), r.dec === 0 ? 'num0' : 'num2'), sCell(rNum(r.diff, r.dec), r.dec === 0 ? 'num0' : 'num2'),
      sCell(r.pct, 'num0'), sCell(r.status)
    ])),
    sRow([]),
    sRow([sCell('Analitik Değerlendirme Notları', 'hdr')]),
    ...(d.notes.length === 0
      ? [sRow([sCell('Tüm temel kısıtlar NASEM (2021) referans aralıkları içerisindedir.')])]
      : d.notes.map(n => sRow([sCell(n)])))
  ];

  const sheet2Rows = [
    sRow([sCell(`GRUP GÜNLÜK VE AYLIK (30 GÜN) YEM LİSTESİ — ${d.heads} BAŞ`, 'title')]),
    sRow([sCell(`Oluşturulma: ${d.dateTr}`, 'sub')]),
    sRow([]),
    sRow([
      sCell('Sınıf', 'hdr'), sCell('Kategori', 'hdr'), sCell('Yem Maddesi', 'hdr'), sCell('Lab', 'hdr'),
      sCell('KM (%)', 'hdr'), sCell('HB/baş (kg)', 'hdr'), sCell('KM/baş (kg)', 'hdr'), sCell('Pay (%KM)', 'hdr'),
      sCell('Grup/gün (kg)', 'hdr'), sCell('Grup/30g (kg)', 'hdr'), sCell('Grup/30g (ton)', 'hdr'),
      sCell('Fiyat (TL/kg)', 'hdr'), sCell('Nakliye (TL/kg)', 'hdr'), sCell('1 Baş (TL/gün)', 'hdr'),
      sCell('Grup (TL/gün)', 'hdr'), sCell('Grup (TL/30g)', 'hdr')
    ]),
    ...d.feedRows.map(r => sRow([
      sCell(r.classLabel), sCell(r.catLabel), sCell(r.name, 'lbl'), sCell(r.labEdited ? 'Evet' : ''),
      sCell(rNum(r.dmPct, 1), 'num1'), sCell(rNum(r.kgHead, 2), 'num2'), sCell(rNum(r.dmHead, 2), 'num2'), sCell(rNum(r.sharePct, 1), 'num1'),
      sCell(rNum(r.grpDayKg, 2), 'num2'), sCell(rNum(r.grpMonthKg, 1), 'num1'), sCell(rNum(r.grpMonthTon, 3), 'num3'),
      sCell(rNum(r.price, 2), 'num2'), sCell(rNum(r.freight, 2), 'num2'), sCell(rNum(r.dayCostHead, 2), 'num2'),
      sCell(rNum(r.grpDayCost, 2), 'num2'), sCell(rNum(r.grpMonthCost, 2), 'num2')
    ])),
    sRow([
      sCell('TOPLAM', 'tot'), sCell('', 'tot'), sCell(`${d.heads} Baş`, 'tot'), sCell('', 'tot'),
      sCell('', 'tot'), sCell(rNum(d.totals.kgHead, 2), 'totNum2'), sCell(rNum(d.totals.dmHead, 2), 'totNum2'), sCell(100, 'totNum1'),
      sCell(rNum(d.totals.grpDayKg, 2), 'totNum2'), sCell(rNum(d.totals.grpMonthKg, 1), 'totNum1'), sCell(rNum(d.totals.grpMonthTon, 3), 'totNum3'),
      sCell('', 'tot'), sCell(rNum(d.totals.grpDayFreightCost, 2), 'totNum2'), sCell(rNum(d.totals.dayCostHead, 2), 'totNum2'),
      sCell(rNum(d.totals.grpDayCost, 2), 'totNum2'), sCell(rNum(d.totals.grpMonthCost, 2), 'totNum2')
    ])
  ];

  const sheet3Rows = [
    sRow([sCell('DÜZENLENMİŞ LABORATUVAR ANALİZLERİ (KM BAZLI)', 'title')]),
    sRow([]),
    sRow([sCell('Yem Maddesi', 'hdr'), sCell('Rasyonda', 'hdr'), sCell('Düzenlenen Alanlar', 'hdr'), sCell('EE (%)', 'hdr'), sCell('NDFD (%)', 'hdr'), sCell('Na (%)', 'hdr'), sCell('K (%)', 'hdr'), sCell('Cl (%)', 'hdr'), sCell('S (%)', 'hdr'), sCell('DCAD (mEq/kg)', 'hdr')]),
    ...(d.labRows.length > 0
      ? d.labRows.map(r => sRow([
          sCell(r.name, 'lbl'), sCell(r.inRation ? 'Evet' : 'Hayır'), sCell(r.editedKeys),
          sCell(rNum(r.ee, 1), 'num1'), sCell(rNum(r.ndfd, 1), 'num1'),
          sCell(rNum(r.na, 2), 'num2'), sCell(rNum(r.k, 2), 'num2'),
          sCell(rNum(r.cl, 2), 'num2'), sCell(rNum(r.s, 2), 'num2'), sCell(rNum(r.dcad, 0), 'num0')
        ]))
      : [sRow([sCell('Özel laboratuvar analizi düzenlenmiş yem bulunmamaktadır.')])])
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="10"/></Style>
  <Style ss:ID="title"><Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#065F46"/></Style>
  <Style ss:ID="sub"><Font ss:FontName="Calibri" ss:Size="9" ss:Italic="1" ss:Color="#475569"/></Style>
  <Style ss:ID="hdr"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F172A" ss:Pattern="Solid"/><Alignment ss:Vertical="Center"/></Style>
  <Style ss:ID="lbl"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/></Style>
  <Style ss:ID="tot"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#064E3B"/><Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/></Style>
  <Style ss:ID="num0"><NumberFormat ss:Format="0"/></Style>
  <Style ss:ID="num1"><NumberFormat ss:Format="0.0"/></Style>
  <Style ss:ID="num2"><NumberFormat ss:Format="0.00"/></Style>
  <Style ss:ID="num3"><NumberFormat ss:Format="0.000"/></Style>
  <Style ss:ID="totNum1"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#064E3B"/><Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/><NumberFormat ss:Format="0.0"/></Style>
  <Style ss:ID="totNum2"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#064E3B"/><Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/><NumberFormat ss:Format="0.00"/></Style>
  <Style ss:ID="totNum3"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#064E3B"/><Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/><NumberFormat ss:Format="0.000"/></Style>
 </Styles>
 <Worksheet ss:Name="Rasyon Ozeti">
  <Table>
   <Column ss:Width="190"/><Column ss:Width="100"/><Column ss:Width="95"/><Column ss:Width="85"/><Column ss:Width="75"/><Column ss:Width="80"/><Column ss:Width="110"/>
   ${sheet1Rows.join('')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Grup Yem Listesi">
  <Table>
   <Column ss:Width="55"/><Column ss:Width="90"/><Column ss:Width="185"/><Column ss:Width="35"/>
   <Column ss:Width="55"/><Column ss:Width="72"/><Column ss:Width="72"/><Column ss:Width="65"/>
   <Column ss:Width="80"/><Column ss:Width="85"/><Column ss:Width="82"/>
   <Column ss:Width="75"/><Column ss:Width="75"/><Column ss:Width="80"/>
   <Column ss:Width="82"/><Column ss:Width="88"/>
   ${sheet2Rows.join('')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Lab Analizleri">
  <Table>
   <Column ss:Width="185"/><Column ss:Width="60"/><Column ss:Width="110"/>
   <Column ss:Width="55"/><Column ss:Width="60"/><Column ss:Width="55"/><Column ss:Width="55"/><Column ss:Width="55"/><Column ss:Width="55"/><Column ss:Width="85"/>
   ${sheet3Rows.join('')}
  </Table>
 </Worksheet>
</Workbook>`;
  const filename = `rasyon_raporu_${d.dateIso}.xls`;
  downloadTextBlob(filename, xml, 'application/vnd.ms-excel;charset=utf-8;');
  toast(`Excel raporu indirildi (${filename}).`);
}

function updateAll() {
  const { sup } = calc();
  save();
  renderTabs();
  renderAnimalInputs();
  renderRationTable(sup.dm);
  renderResults(false);
}

const VALID_TABS = new Set(['animal', 'ration', 'summary', 'library', 'presets', 'help']);

function readTabFromLocation() {
  try {
    const hashTab = (window.location.hash || '').replace(/^#/, '').trim();
    if (VALID_TABS.has(hashTab)) return hashTab;
    const paramTab = new URLSearchParams(window.location.search).get('tab');
    if (paramTab && VALID_TABS.has(paramTab.trim())) return paramTab.trim();
  } catch (_) {}
  return null;
}

function syncUrlTabHash(tab) {
  try {
    if (VALID_TABS.has(tab) && window.location.hash !== '#' + tab) {
      history.replaceState(null, '', '#' + tab);
    }
  } catch (_) {}
}

// Events
document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
  state.activeTab = btn.dataset.tab;
  syncUrlTabHash(state.activeTab);
  save();
  renderTabs();
}));
document.querySelectorAll('.go-tab-btn').forEach(btn => btn.addEventListener('click', () => {
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  state.activeTab = btn.dataset.goTab;
  syncUrlTabHash(state.activeTab);
  save();
  renderTabs();
  window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
}));
window.addEventListener('hashchange', () => {
  const nextTab = readTabFromLocation();
  if (nextTab && nextTab !== state.activeTab) {
    state.activeTab = nextTab;
    save();
    renderTabs();
  }
});
document.querySelectorAll('.js-export-print').forEach(btn => btn.addEventListener('click', () => {
  _printingTmrCard = false;
  buildPrintReport();
  window.print();
}));
const btnPrintTmr = document.getElementById('btn-print-tmr');
if (btnPrintTmr) btnPrintTmr.addEventListener('click', () => {
  _printingTmrCard = true;
  buildTmrPrintReport();
  window.print();
  setTimeout(() => { _printingTmrCard = false; }, 1000);
});
window.addEventListener('afterprint', () => { _printingTmrCard = false; });
document.querySelectorAll('.js-export-csv').forEach(btn => btn.addEventListener('click', exportRationCsv));
document.querySelectorAll('.js-export-xls').forEach(btn => btn.addEventListener('click', exportRationExcel));
window.addEventListener('beforeprint', () => {
  if (_printingTmrCard) buildTmrPrintReport();
  else buildPrintReport();
});

document.querySelectorAll('.preset-btn').forEach(b => b.addEventListener('click', () => {
  const p = PRESETS[b.dataset.preset];
  if (!p) return;
  state.animal = { ...p.animal };
  state.items = p.items.map((x, i) => ({ id: makeId() + '_' + i, ...x }));
  state.activeTab = 'ration';
  toast('Referans rasyon yüklendi ve Rasyon sekmesine geçildi.');
  updateAll();
}));

document.getElementById('in-breed').addEventListener('change', e => {
  const br = BREEDS[e.target.value];
  if (!br) return;
  state.animal.breed = e.target.value;
  state.animal.bw = br.bw;
  state.animal.matureBw = br.matureBw;
  state.animal.fat = br.fat;
  state.animal.prot = br.prot;
  state.animal.lac = br.lac;
  if (state.animal.autoBda) state.animal.bda = Math.round(br.matureBw * 0.066);
  toast(`${br.label} genotip parametreleri uygulandı.`);
  updateAll();
});
document.getElementById('in-type').addEventListener('change', e => {
  state.animal.type = e.target.value;
  updateAll();
});
document.getElementById('in-lact-no').addEventListener('change', e => {
  state.animal.lactNo = Number(e.target.value);
  state.animal.parity = state.animal.lactNo === 1 ? 1 : 2;
  save(); renderResults(true);
});
document.getElementById('in-bcs').addEventListener('change', e => {
  state.animal.bcs = parseFloat(e.target.value) || 3;
  save(); renderResults(true);
});
document.getElementById('in-coat').addEventListener('change', e => {
  state.animal.coatCond = e.target.value;
  save(); renderResults(true);
});
document.getElementById('in-stress').addEventListener('change', e => {
  state.animal.stress = e.target.value;
  if (state.animal.stress === 'none') state.animal.nightCooling = false;
  updateAll();
});
[
  ['in-age', 'age'], ['in-bw', 'bw'], ['in-preg', 'preg'],
  ['in-first-calv', 'firstCalvingAge'], ['in-calv-int', 'calvingInterval'],
  ['in-dim', 'dim'], ['in-milk', 'milk'], ['in-fat', 'fat'],
  ['in-prot', 'prot'], ['in-lac', 'lac'], ['in-mature-bw', 'matureBw'],
  ['in-bda', 'bda'], ['in-adg', 'adg'], ['in-hair', 'hairLen'],
  ['in-temp', 'temp'], ['in-prev-temp', 'prevTemp'], ['in-wind', 'windSpeed'],
  ['in-graze-dist', 'grazeDist'], ['in-graze-trips', 'grazeTrips']
].forEach(([id, key]) => {
  const el = document.getElementById(id);
  if (!el) return;
  const applyVal = (e) => {
    state.animal[key] = e.target.value === '' ? '' : (Number.isFinite(parseFloat(e.target.value)) ? parseFloat(e.target.value) : '');
    if (key === 'matureBw' && state.animal.autoBda) {
      state.animal.bda = Math.round(state.animal.matureBw * 0.066);
      document.getElementById('in-bda').value = state.animal.bda;
    }
    save(); renderResults(true);
  };
  el.addEventListener('input', applyVal);
  el.addEventListener('change', applyVal);
});
document.getElementById('in-auto-mature').addEventListener('change', e => {
  state.animal.autoMatureBw = e.target.checked;
  updateAll();
});
document.getElementById('in-auto-bda').addEventListener('change', e => {
  state.animal.autoBda = e.target.checked;
  updateAll();
});
document.getElementById('in-use-adg').addEventListener('change', e => {
  state.animal.useTargetAdg = e.target.checked;
  updateAll();
});
document.getElementById('in-night-cool').addEventListener('change', e => {
  state.animal.nightCooling = e.target.checked;
  save(); renderResults(true);
});
document.getElementById('in-grazing').addEventListener('change', e => {
  state.animal.grazing = e.target.checked;
  updateAll();
});
document.querySelectorAll('input[name="terrain"]').forEach(r => r.addEventListener('change', e => {
  state.animal.terrain = e.target.value;
  save(); renderResults(true);
}));

const syncHeadCount = (val) => {
  const h = Math.min(5000, Math.max(1, Math.round(parseFloat(val) || 1)));
  state.animal.headCount = h;
  const inH = document.getElementById('in-head-count');
  const rtH = document.getElementById('rt-head-count');
  if (inH && Number(inH.value) !== h) inH.value = h;
  if (rtH && Number(rtH.value) !== h) rtH.value = h;
  document.querySelectorAll('.grp-preset-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.headPreset) === h);
  });
  save(); renderResults(true);
};
const syncLeadFactor = (val) => {
  const lf = Number(val) || 0;
  state.animal.leadFactor = lf;
  const inL = document.getElementById('in-lead-factor');
  const rtL = document.getElementById('rt-lead-factor');
  if (inL && Number(inL.value) !== lf) inL.value = String(lf);
  if (rtL && Number(rtL.value) !== lf) rtL.value = String(lf);
  save(); renderResults(true);
};
document.getElementById('in-head-count').addEventListener('input', e => syncHeadCount(e.target.value));
document.getElementById('rt-head-count').addEventListener('input', e => syncHeadCount(e.target.value));
document.querySelectorAll('.grp-preset-btn').forEach(btn => btn.addEventListener('click', () => {
  syncHeadCount(btn.dataset.headPreset);
}));
document.getElementById('in-lead-factor').addEventListener('change', e => syncLeadFactor(e.target.value));
document.getElementById('rt-lead-factor').addEventListener('change', e => syncLeadFactor(e.target.value));

const syncMilkPrice = (val) => {
  const parsed = val === '' ? 0 : parseFloat(val);
  const mp = Math.min(200, Math.max(0, Number.isFinite(parsed) ? parsed : 0));
  state.animal.milkPrice = mp;
  const inMp = document.getElementById('in-milk-price');
  const sumMp = document.getElementById('sum-milk-price');
  if (inMp && inMp !== document.activeElement && Number(inMp.value) !== mp) inMp.value = mp;
  if (sumMp && sumMp !== document.activeElement && Number(sumMp.value) !== mp) sumMp.value = mp;
  save(); renderResults(true);
};
['input', 'change'].forEach(evt => {
  const inMp = document.getElementById('in-milk-price');
  const sumMp = document.getElementById('sum-milk-price');
  if (inMp) inMp.addEventListener(evt, e => syncMilkPrice(e.target.value));
  if (sumMp) sumMp.addEventListener(evt, e => syncMilkPrice(e.target.value));
});

['A', 'B'].forEach(slot => {
  const lo = slot.toLowerCase();
  const btnSave = document.getElementById(`btn-save-sc-${lo}`);
  const btnLoad = document.getElementById(`btn-load-sc-${lo}`);
  const btnClear = document.getElementById(`btn-clear-sc-${lo}`);
  if (btnSave) btnSave.addEventListener('click', () => {
    saveScenario(slot, `Senaryo ${slot}`);
    renderScenarioPanel();
    toast(`Mevcut rasyon Senaryo ${slot} olarak kaydedildi.`);
  });
  if (btnLoad) btnLoad.addEventListener('click', () => {
    const sc = state.scenarios && state.scenarios[slot];
    if (!sc) return;
    state.animal = { ...PRESETS.mid20.animal, ...deepClone(sc.animal) };
    state.items = deepClone(sc.items).map(it => ({ ...it, id: it.id || makeId() }));
    updateAll();
    toast(`Senaryo ${slot} yüklendi.`);
  });
  if (btnClear) btnClear.addEventListener('click', () => {
    clearScenario(slot);
    renderScenarioPanel();
    toast(`Senaryo ${slot} temizlendi.`);
  });
});

// TMR Mixer Wagon controls
const tmrFeedingsEl = document.getElementById('tmr-feedings');
const tmrTargetDmEl = document.getElementById('tmr-target-dm');
const tmrFixedEl = document.getElementById('tmr-fixed-batch');
if (tmrFeedingsEl) tmrFeedingsEl.addEventListener('change', e => {
  state.tmr.feedingsPerDay = Math.min(6, Math.max(1, Math.round(Number(e.target.value) || 2)));
  save(); renderTmrPanel();
});
if (tmrTargetDmEl) tmrTargetDmEl.addEventListener('change', e => {
  state.tmr.targetDmPct = Math.min(70, Math.max(0, Number(e.target.value) || 0));
  save(); renderTmrPanel();
});
['input', 'change'].forEach(evt => {
  if (tmrFixedEl) tmrFixedEl.addEventListener(evt, e => {
    const val = Math.max(0, parseFloat(e.target.value) || 0);
    state.tmr.fixedBatchKg = val;
    save(); renderTmrPanel();
  });
});
document.querySelectorAll('.tmr-batch-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = Math.max(0, Number(btn.dataset.tmrBatch) || 0);
    state.tmr.fixedBatchKg = val;
    if (tmrFixedEl) tmrFixedEl.value = String(val);
    save(); renderTmrPanel();
  });
});

document.getElementById('btn-load-defaults').addEventListener('click', () => {
  state.animal = { ...PRESETS.mid20.animal };
  toast('Ön tanımlı hayvan ve ortam değerleri yüklendi.');
  updateAll();
});

document.getElementById('btn-save-ration').addEventListener('click', () => {
  const customFeeds = state.feeds.filter(f => !BASE_FEED_IDS.has(f.id));
  const feedPrices = Object.fromEntries(state.feeds.map(f => [f.id, Number(f.price) || 0]));
  const feedFreights = Object.fromEntries(state.feeds.filter(f => (Number(f.freight) || 0) > 0).map(f => [f.id, Number(f.freight)]));
  const feedLabOverrides = {};
  if (state.userLabOverrides) {
    for (const [fid, flags] of Object.entries(state.userLabOverrides)) {
      const f = state.feeds.find(x => x.id === fid);
      if (!f || !flags || typeof flags !== 'object') continue;
      const vals = {};
      for (const k of LAB_KEYS) {
        if (flags[k] && Number.isFinite(Number(f[k]))) vals[k] = Number(f[k]);
      }
      if (Object.keys(vals).length > 0) feedLabOverrides[fid] = vals;
    }
  }
  const payload = { savedAt: new Date().toISOString(), animal: state.animal, items: state.items, customFeeds, feedPrices, feedFreights, userPriceOverrides: state.userPriceOverrides || {}, feedLabOverrides, userLabOverrides: state.userLabOverrides || {}, priceUpdatedLabel: state.priceUpdatedLabel || '' };
  downloadJson('kayitli_rasyon.json', payload);
  toast('Rasyon dosyası indirildi (kayitli_rasyon.json).');
});

document.getElementById('input-load-ration').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (data.animal && Array.isArray(data.items)) {
        if (Array.isArray(data.customFeeds)) {
          const existingIds = new Set(state.feeds.map(f => f.id));
          for (const cf of data.customFeeds) {
            if (cf && cf.id && !existingIds.has(cf.id)) {
              state.feeds.push({ ...cf, cat: CATEGORIES.some(c => c.id === cf.cat) ? cf.cat : (cf.isForage ? 'forage' : 'byproduct') });
              existingIds.add(cf.id);
            }
          }
        }
        const knownIds = new Set(state.feeds.map(f => f.id));
        const missing = data.items.filter(it => !knownIds.has(it.feedId));
        if (data.feedPrices && typeof data.feedPrices === 'object') {
          for (const f of state.feeds) {
            if (Object.prototype.hasOwnProperty.call(data.feedPrices, f.id)) {
              const v = Number(data.feedPrices[f.id]);
              if (Number.isFinite(v) && v >= 0) f.price = v;
            }
          }
        }
        if (data.feedFreights && typeof data.feedFreights === 'object') {
          for (const f of state.feeds) {
            if (Object.prototype.hasOwnProperty.call(data.feedFreights, f.id)) {
              const v = Number(data.feedFreights[f.id]);
              if (Number.isFinite(v) && v >= 0) f.freight = v;
            }
          }
        }
        if (data.userPriceOverrides && typeof data.userPriceOverrides === 'object') {
          state.userPriceOverrides = { ...data.userPriceOverrides };
        }
        if (data.feedLabOverrides && typeof data.feedLabOverrides === 'object') {
          if (!state.userLabOverrides) state.userLabOverrides = {};
          for (const [fid, vals] of Object.entries(data.feedLabOverrides)) {
            const f = state.feeds.find(x => x.id === fid);
            if (!f || !vals || typeof vals !== 'object') continue;
            const flags = state.userLabOverrides[fid] ? { ...state.userLabOverrides[fid] } : {};
            for (const k of LAB_KEYS) {
              if (!Object.prototype.hasOwnProperty.call(vals, k)) continue;
              const rawV = vals[k];
              if (rawV === null || rawV === '' || typeof rawV === 'boolean') continue;
              const numV = Number(rawV);
              const lim = LAB_LIMITS[k];
              if (Number.isFinite(numV) && numV >= lim.min && numV <= lim.max) {
                f[k] = numV;
                flags[k] = true;
              }
            }
            if (Object.keys(flags).length > 0) state.userLabOverrides[fid] = flags;
          }
        }
        if (data.userLabOverrides && typeof data.userLabOverrides === 'object') {
          const clean = sanitizeLabMap(data.userLabOverrides);
          state.userLabOverrides = { ...(state.userLabOverrides || {}), ...clean };
        }
        if (typeof data.priceUpdatedLabel === 'string' && data.priceUpdatedLabel) {
          state.priceUpdatedLabel = data.priceUpdatedLabel;
          const lbl = document.getElementById('price-updated-label');
          if (lbl) lbl.textContent = data.priceUpdatedLabel;
        }
        state.animal = { ...PRESETS.mid20.animal, ...data.animal };
        state.items = data.items.filter(it => knownIds.has(it.feedId)).map(it => ({ ...it, id: it.id || makeId() }));
        if (missing.length > 0) {
          toast(`"${file.name}" yüklendi ancak ${missing.length} bilinmeyen yem atlandı.`);
        } else {
          toast(`"${file.name}" rasyonu yüklendi.`);
        }
        updateAll();
      } else {
        toast('Geçersiz rasyon dosyası.');
      }
    } catch (err) {
      toast('Rasyon dosyası okunamadı.');
    }
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

// Library modal & DB search
document.getElementById('btn-open-library').addEventListener('click', () => {
  document.getElementById('library-modal').classList.remove('hidden');
  renderLibraryModal();
  setTimeout(() => document.getElementById('lib-search').focus(), 40);
});
document.getElementById('btn-close-library').addEventListener('click', () => document.getElementById('library-modal').classList.add('hidden'));
document.getElementById('library-modal').addEventListener('click', e => {
  if (e.target.id === 'library-modal') document.getElementById('library-modal').classList.add('hidden');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.getElementById('library-modal').classList.add('hidden');
    document.getElementById('price-modal').classList.add('hidden');
    closeLabModal();
  }
});

// Lab modal events
document.getElementById('btn-close-lab').addEventListener('click', closeLabModal);
document.getElementById('btn-cancel-lab').addEventListener('click', closeLabModal);
document.getElementById('lab-modal').addEventListener('click', e => {
  if (e.target.id === 'lab-modal') closeLabModal();
});
['lab-na', 'lab-k', 'lab-cl', 'lab-s'].forEach(id => {
  document.getElementById(id).addEventListener('input', updateLabDcadPreview);
});
document.getElementById('btn-reset-lab').addEventListener('click', () => {
  if (!_activeLabFeedId) return;
  const f = state.feeds.find(x => x.id === _activeLabFeedId);
  if (!f) return;
  const def = getDefaultLabValues(f);
  for (const k of LAB_KEYS) f[k] = def.vals[k];
  if (state.userLabOverrides && state.userLabOverrides[f.id]) delete state.userLabOverrides[f.id];
  const name = f.name;
  closeLabModal();
  toast(`"${name}" laboratuvar değerleri varsayılana sıfırlandı.`);
  updateAll();
});
document.getElementById('lab-edit-form').addEventListener('submit', e => {
  e.preventDefault();
  if (!_activeLabFeedId) return;
  const f = state.feeds.find(x => x.id === _activeLabFeedId);
  if (!f) return;
  const parsed = {};
  for (const k of LAB_KEYS) {
    const raw = document.getElementById('lab-' + k).value;
    const lim = LAB_LIMITS[k];
    if (raw === '' || raw === null) {
      toast(`Lütfen geçerli bir ${lim.label} değeri girin.`);
      return;
    }
    const v = Number(raw);
    if (!Number.isFinite(v) || v < lim.min || v > lim.max) {
      toast(`${lim.label} değeri ${lim.min}–${lim.max} aralığında olmalıdır.`);
      return;
    }
    parsed[k] = v;
  }
  const def = getDefaultLabValues(f);
  const flags = {};
  for (const k of LAB_KEYS) {
    f[k] = parsed[k];
    if (Math.abs(parsed[k] - Number(def.vals[k])) > 1e-6) {
      flags[k] = true;
    }
  }
  if (!state.userLabOverrides) state.userLabOverrides = {};
  if (Object.keys(flags).length > 0) state.userLabOverrides[f.id] = flags;
  else delete state.userLabOverrides[f.id];
  const name = f.name;
  const editedCount = Object.keys(flags).length;
  closeLabModal();
  toast(editedCount > 0 ? `"${name}" için ${editedCount} laboratuvar değeri kaydedildi.` : `"${name}" varsayılan laboratuvar değerleriyle eşleşiyor.`);
  updateAll();
});
document.getElementById('lib-search').addEventListener('input', e => { libQuery = e.target.value; renderLibraryModal(); });
document.getElementById('db-search').addEventListener('input', e => { dbQuery = e.target.value; renderDB(); });

// Freight Calculator
function updateFreightCalc() {
  const km = Math.max(0, parseFloat(document.getElementById('fc-km').value) || 0);
  const rate = Math.max(0, parseFloat(document.getElementById('fc-rate').value) || 0);
  const rawTons = numOr(document.getElementById('fc-tons').value, NaN);
  const rawDm = numOr(document.getElementById('fc-dm').value, NaN);
  if (!Number.isFinite(rawTons) || rawTons <= 0 || !Number.isFinite(rawDm) || rawDm <= 0) {
    document.getElementById('fc-result').textContent = 'Geçersiz değer';
    document.getElementById('fc-dm-result').textContent = '—';
    document.getElementById('fc-water').textContent = 'Ton ve KM > 0 olmalı';
    return;
  }
  const tons = Math.max(0.1, rawTons);
  const dm = Math.min(100, Math.max(1, rawDm));
  const trip = km * rate;
  const perKg = trip / (tons * 1000);
  const perKgDm = perKg / (dm / 100);
  const waterPct = Math.max(0, Math.round(100 - dm));
  document.getElementById('fc-result').textContent = `${fmt(perKg, 2)} ₺/kg`;
  document.getElementById('fc-trip').textContent = `Sefer: ${fmt(trip, 0)} ₺`;
  document.getElementById('fc-dm-result').textContent = `${fmt(perKgDm, 2)} ₺/kg KM`;
  document.getElementById('fc-water').textContent = `%${waterPct} su taşınıyor`;
  document.getElementById('fc-cmp-22').textContent = `${fmt(perKg / 0.22, 2)} ₺/kg KM`;
  document.getElementById('fc-cmp-33').textContent = `${fmt(perKg / 0.33, 2)} ₺/kg KM`;
  document.getElementById('fc-cmp-88').textContent = `${fmt(perKg / 0.88, 2)} ₺/kg KM`;
}
document.getElementById('btn-toggle-freight').addEventListener('click', () => {
  document.getElementById('freight-calc-panel').classList.toggle('hidden');
  updateFreightCalc();
});
document.getElementById('btn-close-freight').addEventListener('click', () => {
  document.getElementById('freight-calc-panel').classList.add('hidden');
});
['fc-km', 'fc-rate', 'fc-tons', 'fc-dm'].forEach(id => {
  document.getElementById(id).addEventListener('input', updateFreightCalc);
});
document.querySelectorAll('.fc-dm-preset').forEach(btn => btn.addEventListener('click', () => {
  document.getElementById('fc-dm').value = btn.dataset.fcDm;
  updateFreightCalc();
}));

// Custom feed form
document.getElementById('btn-toggle-custom').addEventListener('click', () => document.getElementById('custom-feed-form').classList.toggle('hidden'));
document.getElementById('btn-close-custom').addEventListener('click', () => document.getElementById('custom-feed-form').classList.add('hidden'));
document.getElementById('custom-feed-form').addEventListener('submit', e => {
  e.preventDefault();
  const cat = document.getElementById('cf-cat').value;
  const nm = document.getElementById('cf-name').value.trim();
  if (!nm) { toast('Lütfen geçerli bir yem adı girin.'); return; }
  const elect = ELECT_CAT[cat] || ELECT_CAT.byproduct;
  const carbDef = CARB_CAT[cat] || CARB_CAT.byproduct;
  const eeDef = EE_CAT[cat] ?? 2.5;
  const nf = {
    id: 'cf_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
    cat,
    name: nm,
    isForage: cat === 'forage',
    step: cat === 'mineral' ? 0.05 : 0.5,
    dm: Math.min(100, Math.max(1, numOr(document.getElementById('cf-dm').value, 89))),
    nel: Math.min(6, Math.max(0, numOr(document.getElementById('cf-nel').value, 0))),
    cp: Math.min(100, Math.max(0, numOr(document.getElementById('cf-cp').value, 0))),
    rdpPct: Math.min(100, Math.max(0, numOr(document.getElementById('cf-rdp').value, 65))),
    ndf: Math.min(100, Math.max(0, numOr(document.getElementById('cf-ndf').value, 0))),
    adf: Math.min(100, Math.max(0, numOr(document.getElementById('cf-adf').value, 0))),
    nfc: Math.min(100, Math.max(0, numOr(document.getElementById('cf-nfc').value, 0))),
    ca: Math.min(45, Math.max(0, numOr(document.getElementById('cf-ca').value, 0))),
    p: Math.min(30, Math.max(0, numOr(document.getElementById('cf-p').value, 0))),
    ee: Math.min(100, Math.max(0, numOr(document.getElementById('cf-ee').value, eeDef))),
    ndfd: Math.min(100, Math.max(0, numOr(document.getElementById('cf-ndfd').value, carbDef.ndfd))),
    stFrac: carbDef.stFrac, rdSt: carbDef.rdSt,
    na: Math.min(50, Math.max(0, numOr(document.getElementById('cf-na').value, elect.na))),
    k: Math.min(60, Math.max(0, numOr(document.getElementById('cf-k').value, elect.k))),
    mg: elect.mg,
    cl: Math.min(70, Math.max(0, numOr(document.getElementById('cf-cl').value, elect.cl))),
    s: Math.min(30, Math.max(0, numOr(document.getElementById('cf-s').value, elect.s))),
    price: Math.max(0, numOr(document.getElementById('cf-price').value, 0))
  };
  if (nf.cp + nf.ndf + nf.nfc > 105) {
    toast(`Uyarı: HP + NDF + NFC toplamı %${fmt(nf.cp + nf.ndf + nf.nfc, 1)} (> %105). Değerleri kontrol edin.`);
  }
  state.feeds.push(nf);
  state.items.push({ id: makeId(), feedId: nf.id, kg: cat === 'mineral' ? 0.1 : 1 });
  e.target.reset();
  document.getElementById('custom-feed-form').classList.add('hidden');
  toast(`"${nf.name}" veri tabanına ve rasyona eklendi.`);
  updateAll();
});

// Price modal UI helpers
function syncPriceUpdatedLabel() {
  const lbl = document.getElementById('price-updated-label');
  if (lbl && state.priceUpdatedLabel) lbl.textContent = state.priceUpdatedLabel;
}

function renderPriceModalMeta() {
  const m = [0, 5, 10].includes(Number(state.retailMarginPct)) ? Number(state.retailMarginPct) : 0;
  document.querySelectorAll('.retail-margin-btn').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.retailMargin) === m);
  });
  const sumEl = document.getElementById('price-tier-summary');
  if (!sumEl) return;
  const map = state.priceSourceMap || {};
  let dCnt = 0, iCnt = 0, fCnt = 0;
  for (const f of state.feeds) {
    const t = map[f.id];
    if (t === 'direct') dCnt++;
    else if (t === 'indexed') iCnt++;
    else if (t === 'fx') fCnt++;
  }
  const parts = [];
  if (dCnt + iCnt + fCnt > 0) parts.push(`${dCnt} Borsa · ${iCnt} Endeks · ${fCnt} Kur`);
  else parts.push(`${state.feeds.length} Yem`);
  if (typeof state.usdTry === 'number' && Number.isFinite(state.usdTry) && state.usdTry > 0) {
    parts.push(`USD/TRY: ${fmt(state.usdTry, 2)}`);
  }
  parts.push(m > 0 ? `Marj: +%${m}` : 'Ham Borsa Bazı');
  sumEl.textContent = parts.join(' · ');
}

function applyPricesAndRefreshUi(priceObj, labelText, respectOverrides = false, markOverrides = false) {
  const n = applyPriceMap(priceObj, labelText, respectOverrides, markOverrides);
  if (n > 0) {
    syncPriceUpdatedLabel();
    renderPriceModalMeta();
    updateAll();
  }
  return n;
}

async function fetchAndApplyPricesUi(url, silent = false, clearOverrides = false) {
  const res = await tryAutoFetchPrices(url, { silent, clearOverrides });
  if (res.ok) {
    if (res.count > 0) {
      syncPriceUpdatedLabel();
      renderPriceModalMeta();
      updateAll();
    }
    if (!silent) toast(res.count > 0 ? `${res.count} yemin fiyatı güncellendi.` : 'Geçersiz fiyat şeması veya eşleşen yem anahtarı bulunamadı.');
  } else if (!res.skippedFileProtocol && !silent) {
    toast('Fiyat JSON dosyası okunamadı (CORS veya adres hatası).');
  }
  return res;
}

// Price modal events
document.getElementById('btn-open-prices').addEventListener('click', () => {
  renderPriceModalMeta();
  document.getElementById('price-modal').classList.remove('hidden');
});
document.querySelectorAll('.retail-margin-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = Number(btn.dataset.retailMargin) || 0;
    applyRetailMargin(m);
    renderPriceModalMeta();
    updateAll();
    toast(m > 0 ? `Tüm ham borsa fiyatlarına +%${m} perakende marjı uygulandı.` : 'Ham borsa fiyatlarına (%0 marj) dönüldü.');
  });
});
document.getElementById('btn-close-prices').addEventListener('click', () => {
  document.getElementById('price-modal').classList.add('hidden');
});
document.getElementById('price-modal').addEventListener('click', e => {
  if (e.target.id === 'price-modal') document.getElementById('price-modal').classList.add('hidden');
});
document.getElementById('btn-apply-market').addEventListener('click', () => {
  const mktMap = MARKET_PRICES_DEC2026.prices || {};
  if (state.userPriceOverrides) Object.keys(mktMap).forEach(id => delete state.userPriceOverrides[id]);
  const n = applyPricesAndRefreshUi(MARKET_PRICES_DEC2026, MARKET_PRICES_DEC2026.source, false, true);
  toast(`${n} yemin fiyatı Aralık 2026 referansıyla güncellendi.`);
  document.getElementById('price-modal').classList.add('hidden');
});
document.getElementById('btn-refresh-live-prices').addEventListener('click', () => {
  if (window.location.protocol === 'file:') {
    toast('Canlı yenileme yalnızca web sunucusunda (GitHub Pages) çalışır; yerel kullanımda JSON Dosyası Yükle seçebilirsiniz.');
    return;
  }
  fetchAndApplyPricesUi('./fiyatlar.json', false, true);
});
document.getElementById('btn-fetch-url').addEventListener('click', () => {
  const url = document.getElementById('price-json-url').value.trim();
  if (!url) { toast('Lütfen geçerli bir JSON adresi girin.'); return; }
  fetchAndApplyPricesUi(url, false);
});
document.getElementById('price-file-input').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      const n = applyPricesAndRefreshUi(data, `Dosyadan yüklendi: ${file.name}`);
      toast(`${n} yemin fiyatı dosyadan güncellendi.`);
      document.getElementById('price-modal').classList.add('hidden');
    } catch (err) {
      toast('Geçersiz JSON dosyası.');
    }
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});
document.getElementById('btn-export-prices').addEventListener('click', () => {
  const payload = {
    updatedAt: new Date().toISOString().slice(0, 10),
    currency: 'TRY',
    unit: 'kg',
    ...(typeof state.usdTry === 'number' ? { usdTry: state.usdTry } : {}),
    prices: Object.fromEntries(state.feeds.map(f => [f.id, Number.isFinite(Number(f.basePrice)) ? Number(f.basePrice) : Number(f.price)]))
  };
  downloadJson('fiyatlar.json', payload);
  toast('fiyatlar.json indirildi.');
});

// Optimuma Dön (auto-balance) & Geri Al (undo snapshot)
const btnAutoBalance = document.getElementById('btn-auto-balance');
const btnUndoRation = document.getElementById('btn-undo-ration');

function updateUndoBtn() {
  if (!btnUndoRation) return;
  btnUndoRation.classList.toggle('hidden', undoStack.length === 0);
  if (undoStack.length > 0) btnUndoRation.textContent = `Geri Al (${undoStack.length})`;
}

function hideBalanceSuggestions() {
  const box = document.getElementById('balance-suggestions');
  if (box) box.classList.add('hidden');
}

function formatSuggestionReason(s) {
  if (s.reasonType === 'dcad') return `DCAD (${fmt(s.currentVal, 0)} mEq/kg)`;
  if (s.reasonType === 'ca') return `Ca (${fmt(s.currentVal, 1)} / ${fmt(s.targetVal, 1)} g)`;
  if (s.reasonType === 'p') return `P (${fmt(s.currentVal, 1)} / ${fmt(s.targetVal, 1)} g)`;
  if (s.reasonType === 'forageNdf') return `Kaba NDF (%${fmt(s.currentVal, 1)})`;
  return '';
}

function renderBalanceSuggestions(req, sup) {
  const box = document.getElementById('balance-suggestions');
  const descEl = document.getElementById('balance-suggestions-desc');
  const actionsEl = document.getElementById('balance-suggestions-actions');
  if (!box || !descEl || !actionsEl) return;

  const suggestions = getBalanceSuggestions(req, sup, state.animal.type, state.items);
  if (suggestions.length === 0) {
    box.classList.add('hidden');
    actionsEl.innerHTML = '';
    return;
  }

  descEl.textContent = `Mevcut rasyondaki yemlerle tam kapanmayan hedefler (${suggestions.map(formatSuggestionReason).join(', ')}) için aşağıdaki eksik bileşenleri tek tıkla ekleyip yeniden dengeleyebilirsiniz:`;
  actionsEl.innerHTML = suggestions.map(s => `<button type="button" data-suggest-feed="${esc(s.feedId)}" data-suggest-kg="${s.kg}" class="px-3 py-1.5 rounded-lg bg-[#b45309] hover:bg-[#0f172a] text-white text-xs font-bold shadow-sm transition">${esc(s.label)}</button>`).join('');
  actionsEl.querySelectorAll('[data-suggest-feed]').forEach(btn => {
    btn.addEventListener('click', () => {
      const fid = btn.dataset.suggestFeed;
      const addKg = Number(btn.dataset.suggestKg) || 0.1;
      if (!state.items.some(x => x.feedId === fid)) {
        const snapshot = state.items.map(it => ({ ...it }));
        state.items.push({ id: makeId(), feedId: fid, kg: addKg });
        handleAutoBalance(snapshot);
      } else {
        handleAutoBalance();
      }
    });
  });
  box.classList.remove('hidden');
}

function handleAutoBalance(customSnapshot = null) {
  const snap = Array.isArray(customSnapshot) ? customSnapshot : state.items.map(it => ({ ...it }));
  const result = autoBalanceRation({ animal: state.animal, items: state.items, feeds: state.feeds });
  if (!result.ok) {
    toast('Dengeleme için mineral dışında en az 2 yem bulunmalıdır.');
    return;
  }
  pushUndo(snap);
  updateUndoBtn();
  state.items = result.items;

  updateAll();
  const { req, sup } = calc();
  renderBalanceSuggestions(req, sup);
  const { nelPct, mpPct, isDryNow, caPctReq, pPctReq, eeMax, partial, hasAnionicSalt } = result.summary;
  const warnSuffix =
    (sup.nfcPct > req.nfcMax ? ` · ⚠ NFC %${fmt(sup.nfcPct, 1)}` : '') +
    (sup.dcad <= -250 ? ` · ⚠ DCAD ${fmt(sup.dcad, 0)}` : '') +
    (isDryNow && sup.dcad > 100 ? ` · ⚠ Kuru Dönem Yüksek DCAD +${fmt(sup.dcad, 0)}` : '') +
    (!isDryNow && (sup.dcad < 200 || sup.dcad > 450) ? ` · ⚠ DCAD ${sup.dcad >= 0 ? '+' : ''}${fmt(sup.dcad, 0)}` : '') +
    (state.animal.type === 'lactating' && sup.dm > req.dmiFill ? ` · ⚠ Doluluk Sınırı (${fmt(req.dmiFill, 1)} kg)` : '') +
    (sup.eePct > eeMax ? ` · ⚠ EE %${fmt(sup.eePct, 1)}` : '') +
    (caPctReq < 90 ? ` · ⚠ Ca %${Math.round(caPctReq)}` : '') +
    (pPctReq < 90 ? ` · ⚠ P %${Math.round(pPctReq)}` : '') +
    (hasAnionicSalt ? ' · Anyonik tuz sabit (mineral sınıfı; DCAD hedefi için elle ayarlayın)' : '');
  toast(`${partial ? 'Kısmi denge (eksik/sınırları kontrol edin)' : 'Dengelendi'}: NEl %${nelPct} · MP %${mpPct} · Ca %${Math.round(caPctReq)} · P %${Math.round(pPctReq)} · DCAD ${sup.dcad >= 0 ? '+' : ''}${fmt(sup.dcad, 0)}${warnSuffix}`);
}

if (btnAutoBalance) btnAutoBalance.addEventListener('click', () => handleAutoBalance());
const btnCloseSuggestions = document.getElementById('btn-close-suggestions');
if (btnCloseSuggestions) btnCloseSuggestions.addEventListener('click', hideBalanceSuggestions);
if (btnUndoRation) btnUndoRation.addEventListener('click', () => {
  if (undoStack.length === 0) return;
  const prev = popUndo();
  state.items = prev.map(it => ({ ...it }));
  hideBalanceSuggestions();
  updateUndoBtn();
  updateAll();
  toast('Bir önceki rasyon durumuna dönüldü.');
});

// Help manual live search across accordion chapters
const helpSearch = document.getElementById('help-search');
const helpSearchCount = document.getElementById('help-search-count');
if (helpSearch) {
  helpSearch.addEventListener('input', () => {
    const q = helpSearch.value.trim().toLocaleLowerCase('tr-TR');
    const chapters = document.querySelectorAll('.guide-chapter');
    let shown = 0;
    chapters.forEach(ch => {
      const match = !q || ch.innerText.toLocaleLowerCase('tr-TR').includes(q);
      ch.classList.toggle('hidden', !match);
      if (match && q && ch.tagName === 'DETAILS') ch.open = true;
      if (match) shown++;
    });
    if (helpSearchCount) {
      if (q) {
        helpSearchCount.classList.remove('hidden');
        helpSearchCount.textContent = shown > 0 ? `${shown} konu eşleşti` : 'Eşleşen konu bulunamadı';
      } else {
        helpSearchCount.classList.add('hidden');
      }
    }
  });
}

// Initialize application state & UI
setSaveWarningHandler(() => toast('Uyarı: Tarayıcı depolaması dolu veya kapalı; değişiklikler kalıcı kaydedilemedi.'));
const loadRes = load();
const initialUrlTab = readTabFromLocation();
if (initialUrlTab) {
  state.activeTab = initialUrlTab;
  save();
}
syncPriceUpdatedLabel();
if (loadRes.droppedCount > 0) {
  setTimeout(() => toast(`${loadRes.droppedCount} geçersiz yem satırı temizlendi.`), 300);
}
renderPriceModalMeta();
updateAll();
if (window.location.protocol !== 'file:') {
  fetchAndApplyPricesUi('./fiyatlar.json', true);
}
