import {
  DAY,
  addDays,
  addDaysISO,
  baselineFrom,
  cloneInputs,
  evaluateTracker,
  fmtISO,
  formatDate,
  formatIN,
  missSplit,
  parseISO,
  planInputs,
  RHYTHM,
  run,
} from './model.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lives = (n) => formatIN(Math.round(n));
const rs = (n) => `Rs ${formatIN(Math.round(n))}`;
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const rec = (n) => {
  if (!Number.isFinite(n)) return '–';
  if (Math.abs(n) < 0.05) return '0';
  if (Math.abs(n) < 10) return formatIN(n, 1);
  return formatIN(Math.round(n));
};
const shortDate = (iso) => {
  const parts = formatDate(iso).split(' ');
  return parts.length >= 3 ? `${parts[1]} ${parts[2]}` : iso;
};

let asOf = '2027-03-22';
let currentDays = [];
let cache = null;
let scheduled = false;

function daysThrough(start, deadline) {
  const s = parseISO(start);
  const endLimit = parseISO(deadline);
  const last = Math.min(endLimit, addDays(s, 59));
  const out = [];
  if (!Number.isFinite(s) || !Number.isFinite(last) || s > last) return out;
  for (let ms = s; ms <= last + 1; ms += DAY) {
    if (ms > last) break;
    out.push(fmtISO(ms));
  }
  return out;
}

function numField(id, label, value, opts = {}) {
  const attrs = [
    opts.min != null ? `min="${opts.min}"` : '',
    opts.max != null ? `max="${opts.max}"` : '',
    `step="${opts.step != null ? opts.step : 1}"`,
  ].join(' ');
  return `<label class="field${opts.full ? ' full' : ''}" for="${id}">${label}<input id="${id}" type="number" value="${esc(value)}" ${attrs}></label>`;
}
function dateField(id, label, value, opts = {}) {
  return `<label class="field${opts.full ? ' full' : ''}" for="${id}">${label}<input id="${id}" type="date" value="${esc(value || '')}"></label>`;
}
function checkField(id, label, on) {
  return `<label class="check" for="${id}"><input id="${id}" type="checkbox" ${on ? 'checked' : ''}>${label}</label>`;
}
function pctValue(fraction) {
  return Math.round(Number(fraction) * 1000) / 10;
}
function section(title, body) {
  return `<details open><summary>${title}</summary><div class="fields">${body}</div></details>`;
}

function formHTML(p) {
  const holidays = [...(p.holidays || []), '', '', '', '', ''].slice(0, 5);
  const clients = p.clients.map((c) => `
    <div class="client" data-client="${esc(c.name)}">
      <div class="client-h"><strong>Client ${esc(c.name)}</strong><span class="tag INFO" id="cstatus-${esc(c.name)}"></span></div>
      <label class="field">Lives<input data-field="lives" type="number" min="0" step="1" value="${esc(c.lives)}"></label>
      <label class="field">Data expected<input data-field="date" type="date" value="${esc(c.date)}"></label>
      <label class="field">Insurer<input data-field="insurer" type="number" min="1" max="9" step="1" value="${esc(c.insurer)}"></label>
      <label class="check"><input data-field="template" type="checkbox" ${c.template ? 'checked' : ''}>Send the HR template</label>
      <label class="field">Template send date<input data-field="send" type="date" value="${esc(c.send || '')}"></label>
      <p class="hint" id="csendby-${esc(c.name)}"></p>
    </div>`).join('');
  return `
    ${section('Capacity', `
      ${numField('assoc', 'Permanent ops associates', p.assoc, { min: 0 })}
      ${numField('rate', 'Records per associate per day', p.rate, { min: 0 })}
      ${checkField('sat', 'Saturday is a working day', p.sat)}
      ${checkField('sun', 'Sunday is a working day', p.sun)}
      <div class="field full"><span>Holidays — ops and product closed (up to 5)</span><div class="holidays">${holidays.map((h, i) => `<input id="holiday-${i}" type="date" value="${esc(h)}" aria-label="Holiday ${i + 1}">`).join('')}</div></div>
      <p class="hint full">The daily engine runs 60 days from the start date. Saturday is on and Sunday is off unless you change them.</p>
    `)}
    ${section('Dates and data quality', `
      ${dateField('start', 'Model start', p.start)}
      ${dateField('deadline', 'Deadline — e-card must exist on or before', p.deadline)}
      ${numField('err', 'Error rate on records as sent by HR (%)', pctValue(p.err), { min: 0, max: 100, step: 0.1 })}
      ${numField('catch', 'Validation catch rate of those errors (%)', pctValue(p.catch), { min: 0, max: 100, step: 0.1 })}
      ${numField('correctedErr', 'Error rate on corrected records coming back (%)', pctValue(p.correctedErr), { min: 0, max: 100, step: 0.1 })}
      ${numField('ret', 'HR correction return time (calendar days)', p.ret, { min: 1 })}
    `)}
    ${section('Insurer timing', `
      ${numField('endorse', 'Upload to endorsement (calendar days)', p.endorse, { min: 0 })}
      ${numField('ecard', 'Endorsement to e-card (calendar days)', p.ecard, { min: 0 })}
    `)}
    ${section('Contract associates', `
      ${checkField('hireOn', 'Use contract hiring', p.hireOn)}
      ${numField('hires', 'Number hired', p.hires, { min: 0 })}
      ${numField('hireMax', 'Training cap', p.hireMax, { min: 0 })}
      ${dateField('hireDate', 'Decision date', p.hireDate)}
      ${numField('lead', 'Calendar days until first productive day', p.lead, { min: 0 })}
      ${numField('rampDays', 'Ramp-up (working days at partial productivity)', p.rampDays, { min: 0 })}
      ${numField('rampPct', 'Productivity during ramp-up (%)', pctValue(p.rampPct), { min: 0, max: 100, step: 1 })}
      ${numField('costPerDay', 'Rs per person per working day', p.costPerDay, { min: 0 })}
      ${dateField('paidUntil', 'Paid until', p.paidUntil)}
      ${numField('delayDays', 'What-if: decide this many days later', p.delayDays, { min: 0 })}
    `)}
    ${section('HR validation template — max 5 clients', `
      ${checkField('tmplOn', 'Use the HR template lever', p.tmplOn)}
      ${numField('tmplMax', 'Max clients (KAM bandwidth)', p.tmplMax, { min: 0, max: 25 })}
      ${numField('tmplLead', 'Must be sent at least this many days before data date', p.tmplLead, { min: 0 })}
      ${numField('tmplErr', 'Error rate if the template landed in time (%)', pctValue(p.tmplErr), { min: 0, max: 100, step: 0.1 })}
      <p class="hint full" id="tmpl-count"></p>
    `)}
    ${section('Bulk validation automation', `
      ${checkField('autoOn', 'Ask product to build automation', p.autoOn)}
      ${dateField('autoReq', 'Request date', p.autoReq)}
      ${dateField('autoEarliest', 'Earliest the build can start', p.autoEarliest)}
      ${numField('build', 'Build length (Mon–Sat working days)', p.build, { min: 0 })}
      ${numField('autoRate', 'Records per associate per day once live', p.autoRate, { min: 0 })}
    `)}
    <details open>
      <summary>Client schedule <span id="lives-total"></span></summary>
      <p class="hint">Lives, the day HR sends data, and insurer. Tick at most 5 clients for the template. A sixth tick is blocked; if the cap is lowered under the flags already on, the lever switches off.</p>
      ${clients}
    </details>
  `;
}

function readForm() {
  const g = (id) => document.getElementById(id);
  const num = (id) => {
    const n = Number(g(id).value);
    return Number.isFinite(n) ? n : 0;
  };
  const holidays = [];
  for (let i = 0; i < 5; i++) {
    const v = g(`holiday-${i}`).value;
    if (v) holidays.push(v);
  }
  const clients = [...document.querySelectorAll('#form-fields .client')].map((el) => ({
    name: el.dataset.client,
    lives: Number(el.querySelector('[data-field=lives]').value) || 0,
    date: el.querySelector('[data-field=date]').value,
    insurer: Number(el.querySelector('[data-field=insurer]').value) || 0,
    template: el.querySelector('[data-field=template]').checked ? 1 : 0,
    send: el.querySelector('[data-field=send]').value,
  }));
  return {
    start: g('start').value,
    ndays: 60,
    deadline: g('deadline').value,
    assoc: num('assoc'),
    rate: num('rate'),
    sat: g('sat').checked ? 1 : 0,
    sun: g('sun').checked ? 1 : 0,
    holidays,
    err: num('err') / 100,
    catch: num('catch') / 100,
    correctedErr: num('correctedErr') / 100,
    ret: num('ret'),
    endorse: num('endorse'),
    ecard: num('ecard'),
    hireOn: g('hireOn').checked ? 1 : 0,
    hires: num('hires'),
    hireMax: num('hireMax'),
    hireDate: g('hireDate').value,
    lead: num('lead'),
    rampDays: num('rampDays'),
    rampPct: num('rampPct') / 100,
    costPerDay: num('costPerDay'),
    paidUntil: g('paidUntil').value,
    tmplOn: g('tmplOn').checked ? 1 : 0,
    tmplMax: num('tmplMax'),
    tmplLead: num('tmplLead'),
    tmplErr: num('tmplErr') / 100,
    autoOn: g('autoOn').checked ? 1 : 0,
    autoReq: g('autoReq').value,
    autoEarliest: g('autoEarliest').value,
    build: num('build'),
    autoRate: num('autoRate'),
    delayDays: num('delayDays'),
    clients,
  };
}

function syncTemplateUi() {
  const maxField = document.getElementById('tmplMax');
  if (!maxField) return;
  const cap = Number(maxField.value);
  const limit = Number.isFinite(cap) && cap >= 0 ? cap : 5;
  const boxes = [...document.querySelectorAll('#form-fields [data-field=template]')];
  const n = boxes.filter((b) => b.checked).length;
  boxes.forEach((b) => {
    b.disabled = !b.checked && n >= limit;
  });
  const label = document.getElementById('tmpl-count');
  if (label) label.textContent = `${n} of ${limit} clients flagged.`;
}

function enforceTemplate(e) {
  const box = e.target.closest('[data-field=template]');
  if (!box) return;
  if (box.checked) {
    const send = box.closest('.client').querySelector('[data-field=send]');
    if (send && !send.value) {
      const date = box.closest('.client').querySelector('[data-field=date]').value;
      const lead = Number(document.getElementById('tmplLead').value) || 7;
      const start = document.getElementById('start').value;
      if (date) {
        const latest = addDaysISO(date, -lead);
        send.value = latest >= start ? latest : start;
      }
    }
  }
  const maxField = document.getElementById('tmplMax');
  const limit = Number(maxField.value);
  const cap = Number.isFinite(limit) && limit >= 0 ? limit : 5;
  const boxes = [...document.querySelectorAll('#form-fields [data-field=template]')];
  if (boxes.filter((b) => b.checked).length > cap) {
    box.checked = false;
  }
  syncTemplateUi();
}

function metricText(m) {
  if (m.id === 'queueAge') return Number.isFinite(m.value) ? `${m.value.toFixed(2)} days of work` : 'No capacity';
  if (m.id === 'load') return m.loadSentinel ? 'No capacity left' : pct(m.value, 1);
  if (m.id === 'rejRate' || m.id === 'ecardPct') return pct(m.value, 1);
  if (m.id === 'daysLeft') return `${m.value} ${m.value === 1 ? 'day' : 'days'}`;
  if (m.id === 'missing') return `${lives(m.value)} lives`;
  return rec(m.value);
}

function chartSVG(planRows, baseRows, total, asOfDate, deadline, lsu) {
  const rows = planRows.filter((r) => r.date <= deadline);
  if (!rows.length) return '';
  const baseMap = new Map(baseRows.map((r) => [r.date, r.cum]));
  const W = 640;
  const H = 248;
  const pad = { l: 42, r: 12, t: 14, b: 32 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const maxY = Math.max(total, 1);
  const n = rows.length;
  const X = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const Y = (v) => pad.t + (1 - Math.max(0, v) / maxY) * ih;
  const line = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
  const planVals = rows.map((r) => r.cum);
  const baseVals = rows.map((r) => baseMap.get(r.date) || 0);
  const area = `${line(planVals)} L${X(n - 1).toFixed(1)} ${Y(0).toFixed(1)} L${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z`;
  const grids = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const y = Y(maxY * t);
    const label = t === 0 ? '0' : `${Math.round((maxY * t) / 1000)}k`;
    return `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="#e6ebf2"/>
      <text x="4" y="${(y + 4).toFixed(1)}" font-size="11" fill="#5c6b80">${label}</text>`;
  }).join('');
  const marks = [];
  const mark = (iso, color) => {
    const i = rows.findIndex((r) => r.date === iso);
    if (i < 0) return;
    marks.push(`<line x1="${X(i).toFixed(1)}" y1="${pad.t}" x2="${X(i).toFixed(1)}" y2="${(H - pad.b).toFixed(1)}" stroke="${color}" stroke-dasharray="3 3"/>`);
  };
  mark(asOfDate, '#2d4d86');
  mark(lsu, '#b54708');
  const labels = [];
  const addLabel = (i, anchor) => {
    if (i < 0 || i >= n) return;
    labels.push(`<text x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" font-size="11" fill="#5c6b80">${esc(shortDate(rows[i].date))}</text>`);
  };
  addLabel(0, 'start');
  addLabel(n - 1, 'end');
  const mid = Math.round((n - 1) / 2);
  if (mid > 4 && mid < n - 5) addLabel(mid, 'middle');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative e-cards for the plan and the baseline, against all lives">
    <title>Cumulative e-cards versus all lives</title>
    ${grids}
    <line x1="${pad.l}" y1="${Y(total).toFixed(1)}" x2="${W - pad.r}" y2="${Y(total).toFixed(1)}" stroke="#b42318" stroke-dasharray="4 3"/>
    ${marks.join('')}
    <path d="${area}" fill="#1f3864" opacity="0.08"/>
    <path d="${line(baseVals)}" fill="none" stroke="#98a2b3" stroke-width="2" stroke-dasharray="5 4"/>
    <path d="${line(planVals)}" fill="none" stroke="#1f3864" stroke-width="2.5"/>
    ${labels.join('')}
  </svg>`;
}

function paint() {
  if (!cache) return;
  const { plan, base, late, inputs } = cache;
  currentDays = daysThrough(plan.params.start, plan.params.deadline);
  if (!currentDays.length) return;
  if (!currentDays.includes(asOf)) asOf = currentDays.find((d) => d >= asOf) || currentDays[currentDays.length - 1];
  const idx = currentDays.indexOf(asOf);
  const slider = document.getElementById('asof');
  slider.max = String(currentDays.length - 1);
  slider.value = String(idx);
  const dateEl = document.getElementById('asof-date');
  dateEl.min = currentDays[0];
  dateEl.max = currentDays[currentDays.length - 1];
  dateEl.value = asOf;
  document.getElementById('asof-label').textContent = formatDate(asOf);
  document.getElementById('scrub-start').textContent = shortDate(currentDays[0]);
  document.getElementById('scrub-end').textContent = shortDate(currentDays[currentDays.length - 1]);
  const snap = evaluateTracker(plan, asOf);
  const row = plan.rows.find((r) => r.date === asOf);
  document.getElementById('scrub-note').textContent = row && row.flag
    ? `${formatDate(asOf)} is a working day. Last safe upload is ${plan.lastSafeUpload ? formatDate(plan.lastSafeUpload) : 'outside the window'}.`
    : `${formatDate(asOf)} is not an ops working day. The queue waits.`;

  const leversOff = !inputs.hireOn && !inputs.tmplOn && !inputs.autoOn;
  document.getElementById('mode').textContent = leversOff ? 'Baseline' : 'Plan';
  const saved = base.miss - plan.miss;
  const per = saved > 0 && plan.cost > 0 ? Math.round(plan.cost / saved) : null;
  const missStatus = plan.miss <= 150 ? 'GREEN' : plan.miss <= 1000 ? 'AMBER' : 'RED';
  document.getElementById('kpis').innerHTML = `
    <article class="card kpi">
      <div class="kicker">E-carded by deadline</div>
      <b id="kpi-ecarded">${lives(plan.ecarded)}</b>
      <div class="sub">of ${lives(plan.total)} lives</div>
    </article>
    <article class="card kpi ${missStatus}">
      <div class="kicker">Lives missing</div>
      <b id="kpi-miss" data-exact="${plan.miss}">${lives(plan.miss)}</b>
      <div class="sub">${missStatus === 'GREEN' ? 'Inside the 150 line' : 'Above the plan line'}</div>
    </article>
    <article class="card kpi">
      <div class="kicker">Last safe upload</div>
      <b id="kpi-lsu">${plan.lastSafeUpload ? shortDate(plan.lastSafeUpload) : '—'}</b>
      <div class="sub">${plan.lastCaught ? `Caught errors back by ${shortDate(plan.lastCaught)}` : ''}</div>
    </article>
    <article class="card kpi">
      <div class="kicker">Contract cost</div>
      <b id="kpi-cost" data-exact="${plan.cost}">${rs(plan.cost)}</b>
      <div class="sub">${per != null ? `${rs(per)} per extra life` : 'No contract spend'}</div>
    </article>
    <article class="card kpi wide">
      <div class="kicker">Baseline vs plan</div>
      <b id="kpi-compare">${lives(base.miss)} missing with no levers · ${lives(plan.miss)} on this plan</b>
      <div class="sub" id="kpi-delay">${saved > 0 ? `${lives(saved)} more lives e-carded than doing nothing. ` : ''}${late ? `Decide ${inputs.delayDays} days later (${formatDate(addDaysISO(inputs.hireDate, inputs.delayDays || 0))}): ${lives(late.miss)} missing · ${rs(late.cost)}.` : 'Contract hiring is off, so a later decision changes nothing.'}</div>
    </article>`;

  const bits = [];
  if (plan.firstProd) bits.push(`Contract staff first productive ${formatDate(plan.firstProd)}`);
  if (plan.fullProd) bits.push(`full speed ${formatDate(plan.fullProd)}`);
  if (plan.golive) bits.push(`automation live ${formatDate(plan.golive)}`);
  else if (inputs.autoOn) bits.push('automation does not go live inside the window');
  if (plan.lastMissed) bits.push(`a missed error must arrive by ${formatDate(plan.lastMissed)}`);
  document.getElementById('key-dates').textContent = bits.join(' · ');

  const calls = snap.metrics.filter((m) => m.status === 'AMBER' || m.status === 'RED');
  const order = { '9:30 am stand-up + 6:30 pm close': 1, '9:30 am + 1 pm': 2, '9:30 am': 3, '11 am': 4, '4 pm (insurer file)': 5, '6:30 pm close': 6 };
  calls.sort((a, b) => (order[a.when] || 9) - (order[b.when] || 9) || a.n - b.n);
  document.getElementById('actions').innerHTML = `
    <h2>Do this today</h2>
    <div class="actions">
      ${calls.length ? calls.map((m) => `
        <div class="action ${m.status}">
          <span class="tag ${m.status}">${m.status}</span>
          <b>${esc(m.action)}</b>
          <div class="who">${esc(m.who)} · ${esc(m.when)} · metric ${m.n}, ${esc(m.label)} is ${esc(metricText(m))}</div>
        </div>`).join('') : '<div class="action ok"><b>Nothing is amber or red.</b><div class="who">Stay on the plan. The 9:30 stand-up can be a status check.</div></div>'}
    </div>`;

  const byId = Object.fromEntries(snap.metrics.map((m) => [m.id, m]));
  const worse = (a, b) => ({ GREEN: 0, INFO: 0, AMBER: 1, RED: 2 }[a.status] >= { GREEN: 0, INFO: 0, AMBER: 1, RED: 2 }[b.status] ? a.status : b.status);
  const stageStatus = {
    queue: worse(byId.waiting, byId.queueAge),
    hr: byId.withHR.status,
    insurer: 'INFO',
    ecardWait: 'INFO',
    ecarded: 'INFO',
  };
  document.getElementById('stages').innerHTML = `
    <h2>Where records are sitting</h2>
    <div class="stages">
      ${snap.stages.map((s) => {
        const age = s.ageMode === 'work'
          ? (Number.isFinite(s.ageDays) ? `${s.ageDays.toFixed(2)} days of work ahead` : 'No capacity to age the queue')
          : s.ageMode === 'calendar'
            ? (s.records > 0.05 ? `Oldest has been sitting ${s.ageDays} ${s.ageDays === 1 ? 'day' : 'days'} · stage time ${s.maxDays} ${s.maxDays === 1 ? 'day' : 'days'}` : 'Nothing sitting')
            : 'Already issued';
        const chips = s.cohorts.filter((c) => c.records >= 0.05).map((c) => `<span>${c.age}d · ${rec(c.records)}</span>`).join('');
        return `<article class="card stage" id="stage-${s.id}" data-records="${s.records}">
          <div class="kicker">${esc(s.label)}</div>
          <div class="count">${rec(s.records)}</div>
          <div class="sub">${esc(age)}</div>
          ${chips ? `<div class="ages">${chips}</div>` : ''}
          <p class="hint">${esc(s.how)}</p>
          ${stageStatus[s.id] === 'INFO' ? '' : `<span class="tag ${stageStatus[s.id]}">${stageStatus[s.id]}</span>`}
        </article>`;
      }).join('')}
    </div>`;

  document.getElementById('metrics').innerHTML = `
    <h2>Eight metrics, with the action each colour triggers</h2>
    <div class="metrics">
      ${snap.metrics.map((m) => `
        <article class="card metric">
          <div class="top"><div class="kicker">${m.n}. ${esc(m.label)}</div><span class="tag ${m.status}">${m.status}</span></div>
          <div class="val">${esc(metricText(m))}</div>
          <div class="bands">
            <span class="${m.status === 'GREEN' ? 'on GREEN' : ''}">Green ${esc(m.green)}</span>
            <span class="${m.status === 'AMBER' ? 'on AMBER' : ''}">Amber ${esc(m.amber)}</span>
            <span class="${m.status === 'RED' ? 'on RED' : ''}">Red ${esc(m.red)}</span>
          </div>
          <div class="now ${m.status}"><b>Now: </b>${esc(m.action)}</div>
          ${m.status !== 'AMBER' && m.actionAmber ? `<p class="alt">If amber: ${esc(m.actionAmber)}</p>` : ''}
          ${m.status !== 'RED' && m.actionRed ? `<p class="alt">If red: ${esc(m.actionRed)}</p>` : ''}
          <p class="who">${esc(m.who)} · ${esc(m.when)}</p>
          <p class="hint">${esc(m.source)} · unit: ${esc(m.unit)}</p>
        </article>`).join('')}
    </div>
    <div class="rhythm" style="margin-top:8px">
      ${RHYTHM.map((r) => `<span><b>${esc(r.time)}</b> ${esc(r.what)} — ${esc(r.detail)}</span>`).join('')}
    </div>`;

  document.getElementById('chart-card').innerHTML = `
    <h2>Cumulative e-cards vs all lives</h2>
    <div class="card chart-card">
      ${chartSVG(plan.rows, base.rows, plan.total, asOf, plan.params.deadline, plan.lastSafeUpload)}
      <div class="legend"><span><i class="plan"></i>Plan</span><span><i class="base"></i>Baseline, no levers</span><span><i class="target"></i>All lives</span></div>
      <p class="hint">Navy line is this plan. Grey is the same inputs with hiring, the template and automation off. The dashed red line is every life. The blue marker is the as-of day; amber is the last safe upload.</p>
      <p id="chart-summary" class="sub">By the deadline the plan has ${lives(plan.ecarded)} e-cards and the baseline has ${lives(base.ecarded)}.</p>
    </div>`;

  const split = missSplit(plan);
  const parts = split ? [split.a, split.b, split.c, split.d] : [];
  const rounded = parts.map((n) => Math.round(n));
  const useInt = rounded.reduce((s, n) => s + n, 0) === Math.round(plan.miss);
  const show = (n) => (useInt ? lives(n) : formatIN(n, 1));
  document.getElementById('split').innerHTML = split ? `
    <h2>Why ${lives(plan.miss)} ${Math.round(plan.miss) === 1 ? 'life misses' : 'lives miss'}</h2>
    <div class="card split">
      <div><span>Still waiting for validation at the end of the last safe upload day</span><b>${show(split.a)}</b></div>
      <div><span>Caught errors that come back from HR too late to re-upload</span><b>${show(split.b)}</b></div>
      <div><span>Errors the insurer rejects too late to fix</span><b>${show(split.c)}</b></div>
      <div><span>Client data that arrives after the last safe upload day</span><b>${show(split.d)}</b></div>
      <div><span>Total</span><b>${show(plan.miss)}</b></div>
    </div>` : '';

  const head = ['Date', 'New', 'Returns', 'Capacity', 'Processed', 'Backlog', 'Uploaded', 'Endorsed', 'E-carded', 'Cumulative'];
  const body = plan.rows.map((r) => {
    const cls = [r.date === asOf ? 'asof' : '', r.date > plan.params.deadline ? 'late' : '', r.flag ? '' : 'off'].filter(Boolean).join(' ');
    const cells = [shortDate(r.date), r.new, r.ret, r.cap, r.proc, r.backlog, r.uploaded, r.endorsed, r.ecard, r.cum];
    return `<tr class="${cls}">${cells.map((c, i) => `<td>${i ? rec(c) : esc(c)}</td>`).join('')}</tr>`;
  }).join('');
  document.getElementById('daily').innerHTML = `
    <h2>Day by day</h2>
    <p class="hint">Same columns as the sheet: arrivals and HR returns, capacity and what was processed, backlog, uploads, endorsements, e-cards, and the running total that counts toward the deadline. Grey rows are Sundays or days after the deadline. The highlighted row is the as-of day.</p>
    <div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;

  const warn = document.getElementById('warnings');
  warn.innerHTML = plan.warnings.map((w) => `<p class="banner">${esc(w)}</p>`).join('');
  const totalEl = document.getElementById('lives-total');
  if (totalEl) totalEl.textContent = `· ${lives(plan.total)} lives`;
  for (const s of plan.clientStatus) {
    const el = document.getElementById(`cstatus-${s.name}`);
    if (el) {
      el.textContent = s.counts ? 'Counts' : s.reason;
      el.className = `tag ${s.counts ? 'GREEN' : s.reason === 'Not selected' ? 'INFO' : 'AMBER'}`;
    }
    const hint = document.getElementById(`csendby-${s.name}`);
    if (hint) hint.textContent = s.sendBy ? `Counts only if sent by ${formatDate(s.sendBy)}.` : '';
  }
}

function recompute() {
  const err = document.getElementById('error');
  let inputs;
  try {
    inputs = readForm();
    const plan = run(inputs);
    const base = run(baselineFrom(inputs));
    let late = null;
    if (inputs.hireOn && inputs.hires > 0 && inputs.hireDate) {
      const shifted = cloneInputs(inputs);
      shifted.hireDate = addDaysISO(inputs.hireDate, Number(inputs.delayDays) || 0);
      late = run(shifted);
    }
    cache = { plan, base, late, inputs };
    err.hidden = true;
    paint();
  } catch (e) {
    err.hidden = false;
    err.textContent = e.message || String(e);
  }
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    recompute();
  });
}

function stepDay(n) {
  const i = currentDays.indexOf(asOf);
  const j = Math.min(currentDays.length - 1, Math.max(0, i + n));
  asOf = currentDays[j] || asOf;
  paint();
}

function boot() {
  const back = document.querySelector('[data-back]');
  if (back && location.protocol !== 'file:') {
    let path = location.pathname;
    if (path.endsWith('/index.html')) path = path.slice(0, -'/index.html'.length);
    else if (!path.endsWith('/')) path += '/';
    back.href = new URL('../index.html', location.origin + path).href;
  }
  document.getElementById('form-fields').innerHTML = formHTML(planInputs());
  syncTemplateUi();
  const fields = document.getElementById('form-fields');
  fields.addEventListener('change', (e) => {
    enforceTemplate(e);
    schedule();
  });
  fields.addEventListener('input', (e) => {
    if (e.target.matches('[data-field=template]')) return;
    if (e.target.id === 'tmplMax') syncTemplateUi();
    schedule();
  });
  document.getElementById('reset-plan').addEventListener('click', () => {
    asOf = '2027-03-22';
    document.getElementById('form-fields').innerHTML = formHTML(planInputs());
    syncTemplateUi();
    recompute();
  });
  document.getElementById('baseline-btn').addEventListener('click', () => {
    for (const id of ['hireOn', 'tmplOn', 'autoOn']) {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    }
    recompute();
  });
  document.getElementById('asof').addEventListener('input', (e) => {
    asOf = currentDays[Number(e.target.value)] || currentDays[0] || asOf;
    paint();
  });
  document.getElementById('asof-date').addEventListener('change', (e) => {
    const v = e.target.value;
    if (currentDays.includes(v)) asOf = v;
    else asOf = currentDays.find((d) => d >= v) || currentDays[currentDays.length - 1] || asOf;
    paint();
  });
  document.getElementById('asof-prev').addEventListener('click', () => stepDay(-1));
  document.getElementById('asof-next').addEventListener('click', () => stepDay(1));
  recompute();
}

boot();
