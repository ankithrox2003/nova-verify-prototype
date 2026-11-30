/**
 * Reference checks for the Renewal Rush capacity model.
 * Headline totals match the reference simulation with the hire decision on
 * Mon 1 Mar 2027. expected-rows.json plan rows are this model at that default;
 * baseline rows are the no-lever simulation. Run: node tests/model.test.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  run,
  planInputs,
  baselineFrom,
  cloneInputs,
  addDaysISO,
  evaluateTracker,
  missSplit,
  formatIN,
  formatDate,
} from '../tracker/model.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, 'expected-rows.json'), 'utf8'));

const failures = [];
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS', name);
  } catch (err) {
    failures.push(name);
    console.log('FAIL', name);
    console.log('    ', err && err.stack ? err.stack : err);
  }
}
function near(actual, expected, tol = 1e-6, msg = '') {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
    throw new Error(`${msg} expected ${expected}, got ${actual} (diff ${Number.isFinite(actual) ? actual - expected : 'NaN'})`);
  }
}
function plan(patch = {}) {
  const p = cloneInputs(planInputs());
  Object.assign(p, patch);
  if (patch.clients) p.clients = patch.clients.map((c) => ({ ...c }));
  if (patch.holidays) p.holidays = [...patch.holidays];
  return p;
}
function base(patch = {}) {
  return baselineFrom(plan(patch));
}
function withClient(p, name, patch) {
  const next = cloneInputs(p);
  const row = next.clients.find((c) => c.name === name);
  if (!row) throw new Error(`no client ${name}`);
  Object.assign(row, patch);
  return next;
}

const ROW_KEYS = ['flag', 'new', 'ret', 'cap', 'proc', 'backlog', 'caught', 'missed', 'clean', 'ecard', 'cum', 'uploaded', 'endorsed', 'rejected', 'retCaught', 'retRejected', 'cumAll'];

function maxRowDiff(actual, expected) {
  let max = 0;
  let where = '';
  if (actual.length !== expected.length) throw new Error(`row count ${actual.length} != ${expected.length}`);
  for (let i = 0; i < actual.length; i++) {
    if (actual[i].date !== expected[i].date) throw new Error(`date ${actual[i].date} != ${expected[i].date}`);
    for (const k of ROW_KEYS) {
      const d = Math.abs(actual[i][k] - expected[i][k]);
      if (d > max) {
        max = d;
        where = `${actual[i].date} ${k}`;
      }
    }
  }
  return { max, where };
}

test('headlines round to the reference plan and baseline', () => {
  const p = run(plan());
  const b = run(base());
  near(p.miss, 93.72653441618604, 1e-6, 'plan miss');
  near(b.miss, 13223.253001846882, 1e-6, 'baseline miss');
  if (p.cost !== 396000) throw new Error(`cost ${p.cost}`);
  if (Math.round(p.miss) !== 94) throw new Error('plan should display as 94');
  if (Math.round(b.miss) !== 13223) throw new Error('baseline should display as 13,223');
  if (p.firstProd !== '2027-03-06') throw new Error(p.firstProd);
  if (p.fullProd !== '2027-03-13') throw new Error(p.fullProd);
  if (p.golive !== '2027-03-12') throw new Error(p.golive);
  if (p.lastSafeUpload !== '2027-03-27') throw new Error(p.lastSafeUpload);
  if (p.lastCaught !== '2027-03-24' || p.lastMissed !== '2027-03-20') throw new Error('last safe arrival dates');
  if (formatIN(Math.round(p.miss)) !== '94') throw new Error(formatIN(Math.round(p.miss)));
  if (formatIN(Math.round(b.miss)) !== '13,223') throw new Error(formatIN(Math.round(b.miss)));
  if (formatIN(p.cost) !== '3,96,000') throw new Error(formatIN(p.cost));
  if (formatDate('2027-03-27') !== 'Sat 27 Mar 2027') throw new Error(formatDate('2027-03-27'));
});

test('1 default inputs vs Python simulation', () => {
  const p = run(plan());
  const b = run(base());
  near(b.miss, 13223.253001846882);
  near(p.miss, 93.72653441618604);
  if (p.cost !== 396000) throw new Error(p.cost);
  near(p.ecarded, 44906.273465583814);
  near(b.ecarded, 31776.746998153118);
});

test('2 all levers off = baseline', () => {
  const off = run(plan({ hireOn: 0, autoOn: 0, tmplOn: 0 }));
  const b = run(base());
  near(off.miss, b.miss);
  if (off.cost !== 0) throw new Error(off.cost);
});

test('3 scenario baseline', () => {
  const b = run(base());
  near(b.miss, 13223.253001846882);
  near(45000 - b.ecarded, b.miss);
});

test('4 permanent associates = 0', () => {
  near(run(base({ assoc: 0 })).miss, 45000);
  near(run(plan({ assoc: 0 })).miss, 230.61792572122795, 1e-6);
});

test('5 error rate 0%', () => {
  const b = run(base({ err: 0 }));
  const returns = b.rows.reduce((s, r) => s + r.ret, 0);
  const uploads = b.rows.filter((r) => r.date <= '2027-03-27').reduce((s, r) => s + r.uploaded, 0);
  near(returns, 0);
  near(b.miss, 10800);
  near(uploads, 34200);
  near(b.ecarded, 34200);
});

test('6 error rate 30%', () => {
  near(run(base({ err: 0.3 })).miss, 15511.30476479244);
  near(run(plan({ err: 0.3 })).miss, 93.72653441618604);
});

test('7 capacity very high', () => {
  near(run(base({ rate: 100000, autoRate: 100000 })).miss, 180);
  near(run(plan({ rate: 100000, autoRate: 100000 })).miss, 72);
});

test('8 shift Client A to 25 Mar', () => {
  const bp = base();
  const pp = plan();
  near(run(withClient(bp, 'A', { date: '2027-03-25' })).miss, 16285.189058312397);
  near(run(withClient(pp, 'A', { date: '2027-03-25' })).miss, 813.726534416186);
});

test('9 hiring decided 5 days later (6 Mar)', () => {
  const late = run(plan({ hireDate: '2027-03-06' }));
  near(late.miss, 93.72653441618604);
  if (late.cost !== 324000) throw new Error(late.cost);
  if (late.firstProd !== '2027-03-11') throw new Error(late.firstProd);
  if (Math.round(late.miss) !== 94) throw new Error('6 Mar hire should display as 94');
  const shifted = run(plan({ hireDate: addDaysISO(planInputs().hireDate, 5) }));
  near(shifted.miss, late.miss);
  if (shifted.cost !== 324000) throw new Error(shifted.cost);
});

test('hire decided 8 Mar, and 11 Mar', () => {
  const mar8 = run(plan({ hireDate: '2027-03-08' }));
  near(mar8.miss, 119.17387656198844);
  if (mar8.cost !== 288000) throw new Error(mar8.cost);
  if (Math.round(mar8.miss * 100) / 100 !== 119.17) throw new Error(mar8.miss);
  const mar11 = run(plan({ hireDate: '2027-03-11' }));
  near(mar11.miss, 146.12627042309032);
  if (mar11.cost !== 252000) throw new Error(mar11.cost);
});

test('10 template on 6 clients switches the lever off', () => {
  const flagged = withClient(plan(), 'V', { template: 1, send: '2027-02-16' });
  const result = run(flagged);
  near(result.miss, 234.78910660910333);
  near(result.miss, run(plan({ tmplOn: 0 })).miss);
  if (result.tmplActive) throw new Error('template lever should be off');
  if (!result.warnings.some((w) => w.startsWith('INVALID'))) throw new Error(result.warnings.join('|'));
});

test('11 template send date too late for A', () => {
  const result = run(withClient(plan(), 'A', { send: '2027-03-12' }));
  near(result.miss, 93.72653441618604);
  if (result.tmplCounted.includes('A')) throw new Error(result.tmplCounted.join(','));
  const counted = result.tmplCounted.join(',');
  if (counted !== 'W,Y,B,C') throw new Error(counted);
});

test('12 deadline moved to 31 Mar', () => {
  const b = run(base({ deadline: '2027-03-31' }));
  const p = run(plan({ deadline: '2027-03-31' }));
  if (p.lastSafeUpload !== '2027-03-26') throw new Error(p.lastSafeUpload);
  if (p.lastCaught !== '2027-03-23') throw new Error(p.lastCaught);
  if (p.lastMissed !== '2027-03-19') throw new Error(p.lastMissed);
  near(b.miss, 14775.02666845272);
  near(p.miss, 180);
});

test('13 Sunday made a working day', () => {
  near(run(base({ sun: 1 })).miss, 11671.371408304207);
  const p = run(plan({ sun: 1 }));
  near(p.miss, 93.72653441618604);
  if (p.cost !== 468000) throw new Error(p.cost);
});

test('14 holiday on Mon 22 Mar', () => {
  near(run(base({ holidays: ['2027-03-22'] })).miss, 14771.244719676462);
  const p = run(plan({ holidays: ['2027-03-22'] }));
  near(p.miss, 93.72653441618604);
  if (p.cost !== 378000) throw new Error(p.cost);
});

test('15 automation requested 8 Mar', () => {
  const p = run(plan({ autoReq: '2027-03-08' }));
  if (p.golive !== '2027-03-19') throw new Error(p.golive);
  near(p.miss, 94.02480462357198);
});

test('16 catch rate 100%', () => {
  const b = run(base({ catch: 1 }));
  const rejections = b.rows.reduce((s, r) => s + r.rejected, 0);
  near(rejections, 0);
  near(b.miss, 13148.269271610214);
});

test('17 corrected records also 15% erroneous', () => {
  near(run(base({ correctedErr: 0.15 })).miss, 13368.349815544276);
  near(run(plan({ correctedErr: 0.15 })).miss, 230.16654277335329);
});

test('18 two inputs changed at once (8 associates, 20% errors)', () => {
  near(run(base({ assoc: 8, err: 0.2 })).miss, 9550.673317783272);
  const p = run(plan({ assoc: 8, err: 0.2 }));
  near(p.miss, 82.94235121821839);
  if (p.cost !== 396000) throw new Error(p.cost);
});

test('19 every day matches the Python simulation', () => {
  const planDiff = maxRowDiff(run(plan()).rows, fixture.plan);
  const baseDiff = maxRowDiff(run(base()).rows, fixture.base);
  if (planDiff.max !== 0) throw new Error(`plan ${planDiff.where} diff ${planDiff.max}`);
  if (baseDiff.max !== 0) throw new Error(`base ${baseDiff.where} diff ${baseDiff.max}`);
  const p = run(plan());
  const b = run(base());
  near(p.rows.find((r) => r.date === '2027-03-11').cap, 3300);
  near(p.rows.find((r) => r.date === '2027-03-12').cap, 4950);
  near(p.rows.find((r) => r.date === '2027-03-18').cap, 7200);
  near(p.ecarded, 44906.273465583814);
  near(b.ecarded, 31776.746998153118);
});

test('integrity: capacity, Sundays, and conservation', () => {
  for (const res of [run(plan()), run(base())]) {
    for (const row of res.rows) {
      if (row.proc > row.cap + 1e-9) throw new Error(`over capacity ${row.date}`);
      if (row.flag === 0 && row.proc > 1e-9) throw new Error(`worked a closed day ${row.date}`);
    }
    const sum = (k) => res.rows.reduce((s, r) => s + r[k], 0);
    const last = res.rows[res.rows.length - 1];
    const gap = sum('new') - (last.cumAll + last.backlog + sum('caught') - sum('retCaught') + sum('missed') - sum('retRejected') + sum('clean') - sum('ecard'));
    if (Math.abs(gap) > 1e-6) throw new Error(`conservation ${gap}`);
    const split = missSplit(res);
    near(split.total, res.miss, 1e-6, 'miss split');
  }
});

test('tracker thresholds on the plan as-of dates', () => {
  const res = run(plan());
  const mar22 = evaluateTracker(res, '2027-03-22');
  const byId = Object.fromEntries(mar22.metrics.map((m) => [m.id, m]));
  near(byId.queueAge.value, 0.16516666666666677, 1e-9);
  if (byId.queueAge.status !== 'GREEN') throw new Error(byId.queueAge.status);
  near(byId.waiting.value, 1189.2, 1e-6);
  if (byId.waiting.status !== 'GREEN') throw new Error(byId.waiting.status);
  near(byId.withHR.value, 753.195236397964, 1e-6);
  if (byId.withHR.status !== 'AMBER') throw new Error(byId.withHR.status);
  if (byId.withHR.action !== 'KAM sends the error list per client by 11 am, asks for same-day fix') throw new Error(byId.withHR.action);
  if (byId.withHR.who !== 'KAM lead' || byId.withHR.when !== '11 am') throw new Error(`${byId.withHR.who} ${byId.withHR.when}`);
  if (byId.daysLeft.value !== 5 || byId.daysLeft.status !== 'AMBER') throw new Error(`${byId.daysLeft.value} ${byId.daysLeft.status}`);
  near(byId.missing.value, 93.72653441618604);
  if (byId.missing.status !== 'GREEN') throw new Error(byId.missing.status);
  if (byId.load.status !== 'GREEN') throw new Error(byId.load.status);
  if (!byId.load.actionRed.includes('extra hiring')) throw new Error(byId.load.actionRed);
  const stage = Object.fromEntries(mar22.stages.map((s) => [s.id, s]));
  near(stage.queue.records, 1189.2, 1e-6);
  near(stage.hr.records, byId.withHR.value);
  near(stage.ecardWait.records, 6768.302188468073, 1e-6);
  near(stage.ecarded.records, 17961.899999999998, 1e-6);
  if (stage.hr.maxDays !== 3 || stage.insurer.maxDays !== 4 || stage.ecardWait.maxDays !== 1) {
    throw new Error('stage TATs');
  }

  const mar18 = evaluateTracker(res, '2027-03-18');
  const w = mar18.metrics.find((m) => m.id === 'waiting');
  near(w.value, 4808.4, 1e-6);
  if (w.status !== 'AMBER') throw new Error(w.status);
  const age = mar18.metrics.find((m) => m.id === 'queueAge');
  near(age.value, 0.6678333333333333, 1e-9);
  if (age.status !== 'AMBER') throw new Error(age.status);

  const apr1 = evaluateTracker(res, '2027-04-01');
  const left = apr1.metrics.find((m) => m.id === 'daysLeft');
  if (left.value !== 0 || left.status !== 'RED') throw new Error(`${left.value} ${left.status}`);

  const baselineCrisis = evaluateTracker(run(base()), '2027-03-22');
  const crisis = baselineCrisis.metrics.find((m) => m.id === 'waiting');
  if (crisis.status !== 'RED') throw new Error(`baseline backlog should be red, got ${crisis.status} (${crisis.value})`);
  if (crisis.value <= 5000) throw new Error(crisis.value);
});

if (failures.length) {
  console.log(`\n${failures.length} failed`);
  process.exit(1);
}
console.log(`\n${passed} passed`);
