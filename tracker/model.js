/**
 * Nova Renewal Rush 45K capacity model.
 * Day-by-day port of the reference simulation (sim.py) and the sheet's Daily engine:
 * aggregate queue, pro-rata error mix, corrected records rejoin on the return day,
 * e-cards on or before the deadline count.
 */

export const DAY = 86400000;

const RAW_CLIENTS = [
  ['D', 950, '2027-02-15', 3],
  ['E', 650, '2027-02-16', 1],
  ['F', 900, '2027-02-17', 1],
  ['G', 1150, '2027-02-18', 1],
  ['H', 800, '2027-02-19', 2],
  ['I', 1000, '2027-02-22', 4],
  ['J', 800, '2027-02-23', 4],
  ['K', 1000, '2027-02-24', 3],
  ['L', 850, '2027-02-25', 4],
  ['M', 700, '2027-02-26', 4],
  ['N', 600, '2027-02-27', 3],
  ['O', 500, '2027-03-01', 3],
  ['P', 750, '2027-03-02', 2],
  ['Q', 400, '2027-03-03', 2],
  ['R', 1100, '2027-03-04', 2],
  ['S', 1050, '2027-03-05', 1],
  ['T', 900, '2027-03-06', 3],
  ['U', 450, '2027-03-09', 4],
  ['V', 1100, '2027-03-10', 3],
  ['W', 700, '2027-03-11', 4],
  ['X', 550, '2027-03-12', 3],
  ['Y', 1100, '2027-03-13', 1],
  ['A', 12000, '2027-03-18', 2],
  ['B', 9000, '2027-03-20', 1],
  ['C', 6000, '2027-03-22', 2],
];

const PLAN_TEMPLATE = new Set(['A', 'B', 'C', 'Y', 'W']);
const PLAN_SEND = '2027-02-16';

export function parseISO(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fmtISO(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(ms, n) {
  return ms + n * DAY;
}

export function addDaysISO(iso, n) {
  return fmtISO(addDays(parseISO(iso), n));
}

export function isoWeekday(ms) {
  const wd = new Date(ms).getUTCDay();
  return wd === 0 ? 7 : wd;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(iso) {
  const ms = parseISO(iso);
  if (!Number.isFinite(ms)) return '';
  const dt = new Date(ms);
  return `${WD[dt.getUTCDay()]} ${dt.getUTCDate()} ${MO[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

export function formatIN(n, digits = 0) {
  if (!Number.isFinite(n)) return '–';
  const neg = n < 0;
  const fixed = Math.abs(n).toFixed(digits);
  const [intRaw, frac] = fixed.split('.');
  let int = intRaw;
  if (int.length > 3) {
    const last3 = int.slice(-3);
    let rest = int.slice(0, -3);
    const parts = [];
    while (rest.length > 2) {
      parts.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest) parts.unshift(rest);
    int = `${parts.join(',')},${last3}`;
  }
  return `${neg ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

function on(v) {
  return v === true || v === 1 || v === '1';
}

function num(v, fallback = 0) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function planInputs() {
  return {
    start: '2027-02-15',
    ndays: 60,
    deadline: '2027-04-01',
    assoc: 6,
    rate: 300,
    sat: 1,
    sun: 0,
    holidays: [],
    err: 0.15,
    catch: 0.8,
    correctedErr: 0,
    ret: 3,
    endorse: 4,
    ecard: 1,
    hireOn: 1,
    hires: 10,
    hireMax: 10,
    hireDate: '2027-03-01',
    lead: 5,
    rampDays: 6,
    rampPct: 0.5,
    costPerDay: 1800,
    paidUntil: '2027-03-31',
    tmplOn: 1,
    tmplMax: 5,
    tmplLead: 7,
    tmplErr: 0.06,
    autoOn: 1,
    autoReq: '2027-02-15',
    autoEarliest: '2027-03-01',
    build: 10,
    autoRate: 450,
    delayDays: 5,
    clients: RAW_CLIENTS.map(([name, lives, date, insurer]) => ({
      name,
      lives,
      date,
      insurer,
      template: PLAN_TEMPLATE.has(name) ? 1 : 0,
      send: PLAN_TEMPLATE.has(name) ? PLAN_SEND : '',
    })),
  };
}

export function cloneInputs(p) {
  return {
    ...p,
    holidays: [...(p.holidays || [])],
    clients: (p.clients || []).map((c) => ({ ...c })),
  };
}

export function baselineFrom(p) {
  const b = cloneInputs(p);
  b.hireOn = 0;
  b.tmplOn = 0;
  b.autoOn = 0;
  return b;
}

function maxWorkOnOrBefore(days, flag, limit) {
  let best = null;
  for (let i = 0; i < days.length; i++) {
    if (flag[i] && days[i] <= limit) best = days[i];
  }
  return best;
}

export function run(raw) {
  const input = raw || planInputs();
  const start = parseISO(input.start);
  const deadline = parseISO(input.deadline);
  const ndays = Math.max(1, Math.round(num(input.ndays, 60)));
  if (!Number.isFinite(start) || !Number.isFinite(deadline)) {
    throw new Error('Start date and deadline must be real dates');
  }

  const assoc = num(input.assoc);
  const rate = num(input.rate);
  const err = num(input.err);
  const catchRate = num(input.catch);
  const correctedErr = num(input.correctedErr);
  const ret = Math.round(num(input.ret, 3));
  const endorse = Math.round(num(input.endorse, 4));
  const ecardDays = Math.round(num(input.ecard, 1));
  const hires = num(input.hires);
  const hireMax = num(input.hireMax, 10);
  const lead = Math.round(num(input.lead, 5));
  const rampDays = Math.round(num(input.rampDays, 6));
  const rampPct = num(input.rampPct, 0.5);
  const costPerDay = num(input.costPerDay, 1800);
  const paidUntil = parseISO(input.paidUntil);
  const tmplMax = Math.round(num(input.tmplMax, 5));
  const tmplLead = Math.round(num(input.tmplLead, 7));
  const tmplErr = num(input.tmplErr, 0.06);
  const build = Math.round(num(input.build, 10));
  const autoRate = num(input.autoRate, 450);
  const hireDate = parseISO(input.hireDate);
  const autoReq = parseISO(input.autoReq);
  const autoEarliest = parseISO(input.autoEarliest);

  const holidaySet = new Set(
    (input.holidays || [])
      .map((h) => (h instanceof Date ? fmtISO(h.getTime()) : String(h || '').slice(0, 10)))
      .filter((h) => Number.isFinite(parseISO(h)))
  );

  const days = Array.from({ length: ndays }, (_, i) => addDays(start, i));
  const dayIndex = new Map(days.map((ms, i) => [fmtISO(ms), i]));

  const flag = days.map((ms) => {
    if (holidaySet.has(fmtISO(ms))) return 0;
    const wd = isoWeekday(ms);
    if (wd === 7) return on(input.sun) ? 1 : 0;
    if (wd === 6) return on(input.sat) ? 1 : 0;
    return 1;
  });
  const idx = [];
  let acc = 0;
  for (const f of flag) {
    acc += f;
    idx.push(acc);
  }

  const pflag = days.map((ms) => (holidaySet.has(fmtISO(ms)) || isoWeekday(ms) === 7 ? 0 : 1));
  const pidx = [];
  acc = 0;
  for (const f of pflag) {
    acc += f;
    pidx.push(acc);
  }

  function firstWd(target) {
    if (!Number.isFinite(target)) return null;
    for (let i = 0; i < days.length; i++) {
      if (days[i] >= target && flag[i]) return i;
    }
    return null;
  }

  const fp = on(input.hireOn) && hires > 0 ? firstWd(addDays(hireDate, lead)) : null;

  let gl = null;
  let buildStart = null;
  if (on(input.autoOn) && Number.isFinite(autoReq) && Number.isFinite(autoEarliest)) {
    const st = Math.max(autoReq, autoEarliest);
    let s = null;
    for (let i = 0; i < days.length; i++) {
      if (days[i] >= st && pflag[i]) {
        s = i;
        break;
      }
    }
    if (s !== null) {
      buildStart = s;
      const target = pidx[s] + build;
      for (let i = 0; i < days.length; i++) {
        if (pflag[i] && pidx[i] >= target) {
          gl = i;
          break;
        }
      }
    }
  }

  const clients = (input.clients || []).map((c) => ({
    name: String(c.name || ''),
    lives: num(c.lives),
    date: String(c.date || ''),
    insurer: num(c.insurer),
    template: on(c.template) ? 1 : 0,
    send: c.send ? String(c.send).slice(0, 10) : '',
  }));

  const flagged = clients.filter((c) => c.template);
  const tmplActive = on(input.tmplOn) && flagged.length <= tmplMax;

  const clientStatus = clients.map((c) => {
    const dd = parseISO(c.date);
    const sendBy = Number.isFinite(dd) ? fmtISO(addDays(dd, -tmplLead)) : '';
    if (!c.template) return { name: c.name, counts: false, reason: 'Not selected', sendBy };
    if (!on(input.tmplOn)) return { name: c.name, counts: false, reason: 'Template lever off', sendBy };
    if (flagged.length > tmplMax) {
      return { name: c.name, counts: false, reason: 'Lever off — more than the max clients', sendBy };
    }
    if (!c.send || !Number.isFinite(parseISO(c.send))) {
      return { name: c.name, counts: false, reason: 'No send date', sendBy };
    }
    const sd = parseISO(c.send);
    if (sd < start) return { name: c.name, counts: false, reason: 'Send date is before the model starts', sendBy };
    if (!Number.isFinite(dd) || sd > addDays(dd, -tmplLead)) {
      return { name: c.name, counts: false, reason: 'Sent too late', sendBy };
    }
    return { name: c.name, counts: true, reason: 'Counts', sendBy };
  });
  const countsByName = new Map(clientStatus.map((s) => [s.name, s.counts]));

  const fresh = new Array(ndays).fill(0);
  const freshErr = new Array(ndays).fill(0);
  for (const c of clients) {
    const i = dayIndex.get(c.date);
    if (i === undefined) continue;
    const e = countsByName.get(c.name) ? tmplErr : err;
    fresh[i] += c.lives;
    freshErr[i] += c.lives * e;
  }

  const caught = new Array(ndays).fill(0);
  const missed = new Array(ndays).fill(0);
  const clean = new Array(ndays).fill(0);
  const uploaded = new Array(ndays).fill(0);
  const endorsed = new Array(ndays).fill(0);
  const rejected = new Array(ndays).fill(0);
  const ecards = new Array(ndays).fill(0);
  const rows = [];

  let backlog = 0;
  let errPend = 0;
  let cum = 0;
  let cumAll = 0;
  let costDays = 0;

  for (let i = 0; i < ndays; i++) {
    const d = days[i];
    const retCaught = i - ret >= 0 ? caught[i - ret] : 0;
    const retRejected = i - endorse - ret >= 0 ? missed[i - endorse - ret] : 0;
    const retn = retCaught + retRejected;
    const retErr = retn * correctedErr;

    let contract = 0;
    if (fp !== null && i >= fp && flag[i]) {
      const n = idx[i] - idx[fp] + 1;
      contract = hires * (n <= rampDays ? rampPct : 1);
      if (Number.isFinite(paidUntil) && d <= paidUntil) costDays += 1;
    }

    const rateToday = gl !== null && i >= gl ? autoRate : rate;
    const cap = flag[i] * (assoc + contract) * rateToday;
    const q = backlog + fresh[i] + retn;
    const eq = errPend + freshErr[i] + retErr;
    const pr = Math.min(cap, q);
    const pe = q > 0 ? (pr * eq) / q : 0;
    backlog = q - pr;
    errPend = eq - pe;
    caught[i] = pe * catchRate;
    missed[i] = pe - caught[i];
    uploaded[i] = pr - caught[i];
    clean[i] = uploaded[i] - missed[i];
    endorsed[i] = i - endorse >= 0 ? clean[i - endorse] : 0;
    rejected[i] = i - endorse >= 0 ? missed[i - endorse] : 0;
    ecards[i] = i - ecardDays >= 0 ? endorsed[i - ecardDays] : 0;
    cumAll += ecards[i];
    if (d <= deadline) cum += ecards[i];

    rows.push({
      date: fmtISO(d),
      flag: flag[i],
      new: fresh[i],
      newErr: freshErr[i],
      ret: retn,
      retCaught,
      retRejected,
      cap,
      proc: pr,
      backlog,
      errPend,
      caught: caught[i],
      missed: missed[i],
      uploaded: uploaded[i],
      clean: clean[i],
      endorsed: endorsed[i],
      rejected: rejected[i],
      ecard: ecards[i],
      cum,
      cumAll,
      contract,
      rate: rateToday,
    });
  }

  const total = clients.reduce((s, c) => s + c.lives, 0);
  const lsuMs = maxWorkOnOrBefore(days, flag, addDays(deadline, -(endorse + ecardDays)));
  const lastCaughtMs = lsuMs == null ? null : maxWorkOnOrBefore(days, flag, addDays(lsuMs, -ret));
  const lastMissedMs = lsuMs == null ? null : maxWorkOnOrBefore(days, flag, addDays(lsuMs, -(endorse + ret)));

  let fullProd = null;
  if (fp !== null) {
    const target = idx[fp] + rampDays;
    for (let i = 0; i < days.length; i++) {
      if (flag[i] && idx[i] >= target) {
        fullProd = fmtISO(days[i]);
        break;
      }
    }
  }

  const warnings = [];
  if (on(input.tmplOn) && flagged.length > tmplMax) {
    warnings.push(`INVALID: more than ${tmplMax} clients flagged - template lever switched OFF in the model`);
  }
  if (hires > hireMax) warnings.push(`Contract hires exceed the training cap of ${hireMax}`);
  if (Number.isFinite(hireDate) && hireDate < start) warnings.push('Hiring decision date is before the model start');
  const outside = clients.filter((c) => !dayIndex.has(c.date)).map((c) => c.name);
  if (outside.length) warnings.push(`Client data falls outside the ${ndays}-day window: ${outside.join(', ')}`);
  const lastDay = fmtISO(days[days.length - 1]);
  if (fmtISO(deadline) > lastDay) {
    warnings.push(`Deadline is after the model window (ends ${formatDate(lastDay)}). Later e-cards are not counted.`);
  }

  return {
    total,
    ecarded: cum,
    miss: total - cum,
    clients,
    cumAll,
    cost: fp !== null ? hires * costPerDay * costDays : 0,
    costDays: fp !== null ? costDays : 0,
    firstProd: fp !== null ? fmtISO(days[fp]) : null,
    fullProd,
    golive: gl !== null ? fmtISO(days[gl]) : null,
    buildStart: buildStart !== null ? fmtISO(days[buildStart]) : null,
    lastSafeUpload: lsuMs == null ? null : fmtISO(lsuMs),
    lastCaught: lastCaughtMs == null ? null : fmtISO(lastCaughtMs),
    lastMissed: lastMissedMs == null ? null : fmtISO(lastMissedMs),
    tmplActive,
    tmplCounted: clientStatus.filter((s) => s.counts).map((s) => s.name),
    clientStatus,
    warnings,
    rows,
    params: {
      assoc,
      rate,
      ret,
      endorse,
      ecard: ecardDays,
      deadline: fmtISO(deadline),
      start: fmtISO(start),
      ndays,
    },
  };
}

function sumWhere(rows, pred, pick) {
  let s = 0;
  for (const r of rows) if (pred(r)) s += pick(r);
  return s;
}

export function missSplit(result) {
  const lsu = result.lastSafeUpload;
  if (!lsu) return null;
  const { ret, endorse } = result.params;
  const cutCaught = addDaysISO(lsu, -ret);
  const cutMissed = addDaysISO(lsu, -(endorse + ret));
  const a = result.rows.find((r) => r.date === lsu)?.backlog || 0;
  const b = sumWhere(result.rows, (r) => r.date > cutCaught && r.date <= lsu, (r) => r.caught);
  const c = sumWhere(result.rows, (r) => r.date > cutMissed && r.date <= lsu, (r) => r.missed);
  const d = (result.clients || []).reduce((s, client) => s + (client.date > lsu ? client.lives : 0), 0);
  return { a, b, c, d, total: a + b + c + d, cutCaught, cutMissed };
}

function cohorts(rows, asOf, windowDays, pick) {
  if (windowDays <= 0) return [];
  const cut = addDaysISO(asOf, -windowDays);
  const out = [];
  for (const r of rows) {
    if (r.date > cut && r.date <= asOf) {
      const age = Math.round((parseISO(asOf) - parseISO(r.date)) / DAY);
      out.push({ age, records: pick(r), date: r.date });
    }
  }
  return out;
}

function bandStatus(value, spec) {
  if (spec.kind === 'info') return 'INFO';
  if (spec.kind === 'high') {
    if (value >= spec.greenMin) return 'GREEN';
    if (value >= spec.amberMin) return 'AMBER';
    return 'RED';
  }
  if (value <= spec.lo) return 'GREEN';
  if (value <= spec.hi) return 'AMBER';
  return 'RED';
}

const METRIC_DEFS = [
  {
    id: 'queueAge',
    n: 1,
    label: 'Validation queue age',
    unit: 'days of work',
    source: 'Daily: Backlog c/f / validation capacity',
    green: '<= 0.5',
    amber: '0.5 - 1.0',
    red: '> 1.0',
    lo: 0.5,
    hi: 1,
    actionAmber: 'Re-sequence: validate oldest first, associates start 1 hour early',
    actionRed: 'Approve a Sunday shift for this week (Inputs: Sunday=1 to size it); tell Head of Ops by 7 pm',
    who: 'Ops lead',
    when: '9:30 am stand-up + 6:30 pm close',
  },
  {
    id: 'waiting',
    n: 2,
    label: 'Records waiting validation',
    unit: 'records',
    source: 'Daily: Backlog carried forward',
    green: '<= 1,800',
    amber: '1,800 - 5,000',
    red: '> 5,000',
    lo: 1800,
    hi: 5000,
    actionAmber: 'Move upload/QA staff onto validation for the day',
    actionRed: 'Pull hiring forward / add contract heads if before the hiring cut-off; else Sunday shift',
    who: 'Ops lead',
    when: '9:30 am + 1 pm',
  },
  {
    id: 'load',
    n: 3,
    label: 'Load-to-capacity until last safe upload',
    unit: 'ratio',
    source: 'Daily: (backlog + arrivals + returns due up to last safe upload) / capacity in the same days',
    green: '<= 85%',
    amber: '85% - 100%',
    red: '> 100%',
    lo: 0.85,
    hi: 1,
    actionAmber: 'Confirm hiring agency has bench ready; ask KAM for exact data dates',
    actionRed: "Trigger extra hiring / weekend shifts now; this is the 'backlog that triggers hiring' rule",
    who: 'Head of Ops',
    when: '9:30 am',
  },
  {
    id: 'withHR',
    n: 4,
    label: 'Records with client HR for correction',
    unit: 'records',
    source: 'Daily: caught (last ret days) + insurer-rejected (last ret days)',
    green: '<= 300',
    amber: '300 - 800',
    red: '> 800',
    lo: 300,
    hi: 800,
    actionAmber: 'KAM sends the error list per client by 11 am, asks for same-day fix',
    actionRed: 'KAM escalates to client HR head; daily call until cleared',
    who: 'KAM lead',
    when: '11 am',
  },
  {
    id: 'rejRate',
    n: 5,
    label: 'Insurer rejection rate today',
    unit: '% of endorsements',
    source: 'Daily: rejected / (endorsed + rejected)',
    green: '<= 2%',
    amber: '2% - 4%',
    red: '> 4%',
    lo: 0.02,
    hi: 0.04,
    actionAmber: 'Quality checks which client/insurer drives it; add that rule to validation',
    actionRed: 'Send HR template to that client; ask insurer for the rejection list the same day',
    who: 'Quality lead',
    when: '4 pm (insurer file)',
  },
  {
    id: 'ecardPct',
    n: 6,
    label: 'Lives with an e-card so far',
    unit: '% of all lives',
    source: 'Daily: cumulative e-cards / total lives',
    green: '—',
    amber: '—',
    red: '—',
    kind: 'info',
    actionAmber: '',
    actionRed: '',
    who: 'Head of Ops',
    when: '6:30 pm close',
  },
  {
    id: 'missing',
    n: 7,
    label: 'Projected lives missing on deadline',
    unit: 'lives',
    source: 'Daily: total lives - cumulative e-cards at deadline',
    green: '<= 150',
    amber: '150 - 1,000',
    red: '> 1,000',
    lo: 150,
    hi: 1000,
    actionAmber: 'Prepare Plan B list (names by client) and insurer priority list',
    actionRed: 'CEO update same evening; start client HR calls per Plan B',
    who: 'Head of Ops → CEO',
    when: '6:30 pm close',
  },
  {
    id: 'daysLeft',
    n: 8,
    label: 'Ops working days left to last safe upload',
    unit: 'days',
    source: 'Daily working-day flag, Outputs last safe upload date',
    green: '>= 6',
    amber: '2 - 5',
    red: '<= 1',
    kind: 'high',
    greenMin: 6,
    amberMin: 2,
    actionAmber: 'Deadline mode: validate only records that can still make it; others go to Plan B list',
    actionRed: 'Freeze: everything not uploaded by 27 Mar goes on the insurer priority list',
    who: 'Ops lead',
    when: '9:30 am',
  },
];

export const RHYTHM = [
  { time: '9:30 am', what: 'Stand-up', detail: 'Metrics 1, 2, 3 and 8 set today’s staffing' },
  { time: '11:00 am', what: 'KAM', detail: 'Metric 4 — error lists out to client HR' },
  { time: '1:00 pm', what: 'Queue re-check', detail: 'Metric 2 — move people if the backlog grew' },
  { time: '4:00 pm', what: 'Insurer file', detail: 'Metric 5 — rejection rate from today’s endorsements' },
  { time: '6:30 pm', what: 'Close', detail: 'Metrics 6 and 7 — 3-line WhatsApp to Head of Ops' },
];

export function evaluateTracker(result, asOf) {
  const rows = result.rows;
  let i = rows.findIndex((r) => r.date === asOf);
  if (i < 0) i = 0;
  const row = rows[i];
  const next = rows[Math.min(i + 1, rows.length - 1)];
  const { assoc, rate, ret, endorse, ecard } = result.params;
  const lsu = result.lastSafeUpload;

  const capSum = row.cap + next.cap;
  let queueAge;
  if (capSum === 0) {
    const denom = assoc * rate;
    queueAge = denom === 0 ? (row.backlog > 0 ? Infinity : 0) : row.backlog / denom;
  } else {
    queueAge = row.backlog / Math.max(row.cap, next.cap);
  }

  const waiting = row.backlog;

  let capAhead = 0;
  let arrivals = 0;
  if (lsu) {
    for (const r of rows) {
      if (r.date > asOf && r.date <= lsu) {
        capAhead += r.cap;
        arrivals += r.new + r.ret;
      }
    }
  }
  const load = capAhead === 0 ? (waiting > 0 ? 9.99 : 0) : (waiting + arrivals) / capAhead;
  const loadSentinel = capAhead === 0 && waiting > 0;

  const hrCut = addDaysISO(asOf, -ret);
  const withHR = sumWhere(rows, (r) => r.date > hrCut && r.date <= asOf, (r) => r.caught + r.rejected);

  const denom = row.endorsed + row.rejected;
  const rejRate = denom === 0 ? 0 : row.rejected / denom;

  const ecardPct = result.total > 0 ? row.cumAll / result.total : 0;
  const missing = result.miss;
  const daysLeft = lsu ? rows.filter((r) => r.date > asOf && r.date <= lsu && r.flag).length : 0;

  const values = { queueAge, waiting, load, withHR, rejRate, ecardPct, missing, daysLeft };

  const metrics = METRIC_DEFS.map((def) => {
    const value = values[def.id];
    const status = bandStatus(value, def);
    let action = 'On track — no extra action';
    if (status === 'AMBER') action = def.actionAmber;
    else if (status === 'RED') action = def.actionRed;
    else if (status === 'INFO') action = 'Context only — read it at the 6:30 pm close';
    return { ...def, value, status, action, loadSentinel: def.id === 'load' ? loadSentinel : false };
  });

  const hrCohorts = cohorts(rows, asOf, ret, (r) => r.caught + r.rejected);
  const insurerCohorts = cohorts(rows, asOf, endorse, (r) => r.uploaded);
  const ecardCohorts = cohorts(rows, asOf, ecard, (r) => r.endorsed);
  const oldest = (list) => {
    let age = 0;
    let any = false;
    for (const c of list) {
      if (c.records > 1e-9 && c.age >= age) {
        age = c.age;
        any = true;
      }
    }
    return any ? age : 0;
  };

  const stages = [
    {
      id: 'queue',
      label: 'Awaiting validation',
      records: waiting,
      ageDays: queueAge,
      ageMode: 'work',
      maxDays: null,
      cohorts: [],
      how: 'Backlog carried forward. Age is days of work ahead, not a calendar age — the queue is aggregate.',
    },
    {
      id: 'hr',
      label: 'With HR for correction',
      records: withHR,
      ageDays: oldest(hrCohorts),
      ageMode: 'calendar',
      maxDays: ret,
      cohorts: hrCohorts,
      how: 'Caught at validation plus insurer rejections still inside the HR return window.',
    },
    {
      id: 'insurer',
      label: 'Uploaded, awaiting endorsement',
      records: sumWhere(insurerCohorts, () => true, (c) => c.records),
      ageDays: oldest(insurerCohorts),
      ageMode: 'calendar',
      maxDays: endorse,
      cohorts: insurerCohorts,
      how: 'Uploads in the last endorsement window. They sit at the insurer until the TAT is up.',
    },
    {
      id: 'ecardWait',
      label: 'Endorsed, awaiting e-card',
      records: sumWhere(ecardCohorts, () => true, (c) => c.records),
      ageDays: oldest(ecardCohorts),
      ageMode: 'calendar',
      maxDays: ecard,
      cohorts: ecardCohorts,
      how: 'Clean endorsements in the last e-card window.',
    },
    {
      id: 'ecarded',
      label: 'E-carded',
      records: row.cumAll,
      ageDays: null,
      ageMode: 'none',
      maxDays: null,
      cohorts: [],
      how: 'Cumulative e-cards, including any generated after you are looking.',
    },
  ];

  return { asOf: row.date, metrics, stages, rhythm: RHYTHM };
}
