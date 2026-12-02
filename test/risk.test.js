import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../src/risk.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('haircutPct', () => {
  close(r.haircutPct(100, 97), 3);
  close(r.haircutPct(100, 100), 0);
  assert.equal(r.haircutPct(0, 1), null);
  assert.equal(r.haircutPct(100, null), null);
  assert.ok(r.haircutPct(100, 101) < 0, 'a better-than-mark fill is a negative haircut');
});

test('cpmmHaircutPct matches x/(R+x) with R = reserve/2', () => {
  // reserve 2M -> 1M per side; selling 10k loses 10k/(1M+10k)
  close(r.cpmmHaircutPct(10_000, 2_000_000), (10_000 / 1_010_000) * 100);
  assert.equal(r.cpmmHaircutPct(0, 1e6), null);
  assert.equal(r.cpmmHaircutPct(10, 0), null);
  assert.ok(r.cpmmHaircutPct(1e6, 1e6) > r.cpmmHaircutPct(1e5, 1e6), 'impact grows with size');
});

test('realizedVol on a known series', () => {
  // alternating +10% / -10% log returns -> stdev ~ 0.1 * sqrt(n/(n-1))
  const closes = [100];
  for (let i = 0; i < 20; i++) closes.push(closes.at(-1) * Math.exp(i % 2 ? -0.1 : 0.1));
  const v = r.realizedVol(closes);
  assert.equal(v.observations, 20);
  close(v.dailyPct, 10 * Math.sqrt(20 / 19), 1e-6);
  close(v.annualizedPct, v.dailyPct * Math.sqrt(365), 1e-9);
  assert.equal(r.realizedVol([1, 2, 3]), null, 'needs a week of data');
  close(r.realizedVol(Array(10).fill(5)).dailyPct, 0);
});

test('var95Usd', () => {
  close(r.var95Usd(1000, 10), 1000 * (1 - Math.exp(-0.1645)));
  assert.equal(r.var95Usd(1000, null), null);
});

test('daysToExit', () => {
  close(r.daysToExit(10_000, 100_000), 1); // 10% of 100k per day
  assert.equal(r.daysToExit(10, 0), Infinity);
  assert.equal(r.daysToExit(0, 0), 0);
});

test('maxSizeWithin interpolates in log-size', () => {
  const ladder = [
    { sizeUsd: 100, haircutPct: 0.2 },
    { sizeUsd: 1000, haircutPct: 0.5 },
    { sizeUsd: 10000, haircutPct: 1.5 },
    { sizeUsd: 100000, haircutPct: 8 },
  ];
  const one = r.maxSizeWithin(ladder, 1);
  assert.equal(one.bound, 'interpolated');
  close(one.sizeUsd, 10 ** (3 + 0.5), 1e-6); // halfway between 0.5% and 1.5% -> sqrt(1k*10k)
  assert.equal(r.maxSizeWithin(ladder, 0.1).bound, 'below-smallest');
  assert.equal(r.maxSizeWithin(ladder, 20).bound, 'above-largest');
  assert.equal(r.maxSizeWithin([{ sizeUsd: 1, haircutPct: null }], 1).bound, 'no-data');
});

test('grade adds explainable points', () => {
  const clean = r.grade({ haircutPct: 0.4, daysToExit: 0.2, annualVolPct: 60, top10Pct: 20 });
  assert.equal(clean.grade, 'A');
  assert.equal(clean.points, 0);

  const rug = r.grade({ noRoute: true, daysToExit: Infinity, mintAuthority: 'x', freezeAuthority: 'y', top10Pct: 99 });
  assert.equal(rug.grade, 'E');
  assert.equal(rug.points, 4 + 3 + 2 + 2 + 2);
  assert.equal(rug.reasons.length, 5);

  const usdc = r.grade({ haircutPct: 0.05, daysToExit: 0.01, mintAuthority: 'circle', freezeAuthority: 'circle', top10Pct: 90, issuerControlled: true });
  assert.equal(usdc.grade, 'A', 'issuer-backed stablecoins are not penalised for expected authorities');
  assert.ok(usdc.reasons.some((x) => x.points === 0));

  assert.ok(r.grade({ isHoneypot: 'yes' }).points >= 4);
  assert.equal(r.grade({ transferFeeBps: 250, permanentDelegate: 'z' }).points, 4);
});

test('summarize keeps no-route positions out of the haircut', () => {
  const s = r.summarize([
    { analyzed: true, markUsd: 1000, realizedUsd: 1000 },
    { analyzed: true, markUsd: 500, realizedUsd: 450, var95Usd: 40 },
    { analyzed: true, markUsd: 300, noRoute: true, realizedUsd: null },
    { analyzed: false, markUsd: 20 },
  ]);
  close(s.markUsd, 1820);
  close(s.analyzedMarkUsd, 1500);
  close(s.realizableUsd, 1450);
  close(s.haircutUsd, 50);
  close(s.haircutPct, (50 / 1500) * 100);
  close(s.noRouteMarkUsd, 300);
  close(s.unanalyzedMarkUsd, 20);
  close(s.var95UsdUndiversified, 40);
});
