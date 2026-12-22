/**
 * NASEM (2021) Dairy Cattle Nutrition & Ration Auto-Balancing Engine.
 * Pure mathematical module: zero DOM, UI, browser global, storage, or network dependencies.
 */

export const BREEDS = {
  holstein: { label: 'Holstein', bw: 650, matureBw: 650, fat: 3.5, prot: 3.2, lac: 4.8, maintFactor: 1.00 },
  simental: { label: 'Simental', bw: 680, matureBw: 680, fat: 4.0, prot: 3.4, lac: 4.8, maintFactor: 0.96 },
  montofon: { label: 'Montofon', bw: 660, matureBw: 660, fat: 4.1, prot: 3.5, lac: 4.8, maintFactor: 0.98 },
  jersey:   { label: 'Jersey',   bw: 450, matureBw: 450, fat: 4.9, prot: 3.8, lac: 4.7, maintFactor: 1.04 }
};

export const numOr = (val, fallback) => {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

const buildFeedLookup = (feeds) => {
  const list = Array.isArray(feeds) ? feeds : [];
  const map = new Map();
  for (const f of list) {
    if (f && f.id) map.set(f.id, f);
  }
  const fallback = list[0] || {};
  return (id) => map.get(id) || fallback;
};

/**
 * Computes NASEM (2021) animal nutrient requirements (`req`) and ration supply (`sup`).
 * @param {object} animal
 * @param {Array<object>} items
 * @param {Array<object>} feeds
 * @returns {{ req: object, sup: object }}
 */
export function calculateRation(animal, items, feeds) {
  const a = animal || {};
  const resolveFeed = buildFeedLookup(feeds);
  const rationItems = Array.isArray(items) ? items : [];

  const breed = BREEDS[a.breed] || BREEDS.holstein;
  const bw = Math.max(100, numOr(a.bw, breed.bw));
  const mbw = Math.pow(bw, 0.75);
  const isLact = a.type === 'lactating';
  const isDry = a.type === 'dry';
  const isHeifer = a.type === 'heifer';
  const headCount = Math.max(1, Math.round(Number(a.headCount) || 1));
  const leadFactor = Math.max(0, Number(a.leadFactor) || 0);
  const baseMilk = isLact ? Math.max(0, Number(a.milk) || 0) : 0;
  const milk = isLact ? baseMilk * (1 + leadFactor / 100) : 0;
  const fat = Math.max(0.5, numOr(a.fat, breed.fat));
  const prot = Math.max(0.5, numOr(a.prot, breed.prot));
  const lac = Math.max(0.5, numOr(a.lac, breed.lac));
  const rawDim = numOr(a.dim, 150);
  const dim = Math.max(0, rawDim);
  const preg = Math.min(285, Math.max(0, numOr(a.preg, 0)));
  const lactNo = Number(a.lactNo || (a.parity === 1 ? 1 : 3));
  const parityFactor = lactNo === 1 ? 0.95 : 1.00;
  const matureBw = a.autoMatureBw ? breed.matureBw : (Number(a.matureBw) || breed.matureBw);
  const bda = a.autoBda ? Math.round(matureBw * 0.066) : (Number(a.bda) || 43);
  const temp = numOr(a.temp, 20);
  const prevTemp = Number(a.prevTemp ?? 20);
  const wind = Math.max(0, Number(a.windSpeed) || 0);
  const hair = Math.max(0.2, numOr(a.hairLen, 1));
  const ageMonths = Math.max(6, numOr(a.age, 54));

  const fcm = 0.4 * milk + 15 * (milk * (fat / 100));
  const milkNelPerKg = 0.0929 * fat + 0.0585 * prot + 0.0395 * lac;
  const milkE = isLact ? milk * milkNelPerKg : 0;
  const parityP = lactNo >= 2 ? 1 : 0;
  const bcsVal = Math.min(5, Math.max(1, numOr(a.bcs, 3.0)));
  // NASEM 2021 Eq. 2-1 (lactating), dry / heifer DMI estimates
  const dmiBase = isLact
    ? Math.max(4, (3.7 + 5.7 * parityP + 0.305 * milkE + 0.022 * bw + (-0.689 - 1.87 * parityP) * bcsVal) * (1 - (0.212 + 0.136 * parityP) * Math.exp(-0.053 * dim)))
    : (isDry ? 0.0185 * bw * (preg > 259 ? 0.85 : 1) : bw * 0.022);
  let dmiReq = dmiBase;
  const effHeatStress = temp <= 10 ? 'none' : (a.stress || 'none');
  if (temp < 0) dmiReq *= 1.04;
  if (effHeatStress === 'mild') dmiReq *= (a.nightCooling ? 0.97 : 0.95);
  else if (effHeatStress === 'moderate') dmiReq *= (a.nightCooling ? 0.94 : 0.92);
  else if (effHeatStress === 'severe') dmiReq *= (a.nightCooling ? 0.91 : 0.88);
  else if (temp > 25) dmiReq *= 0.97;

  const nelMaintBase = 0.10 * mbw * breed.maintFactor;
  let nelMaint = nelMaintBase;
  if (effHeatStress === 'mild') nelMaint *= (a.nightCooling ? 1.04 : 1.07);
  else if (effHeatStress === 'moderate') nelMaint *= (a.nightCooling ? 1.09 : 1.14);
  else if (effHeatStress === 'severe') nelMaint *= (a.nightCooling ? 1.14 : 1.25);
  else if (temp > 25) nelMaint *= 1.04;

  // Cold stress adjustment (coat condition, hair depth, wind speed, prior month temp)
  let coldAdd = 0;
  if (temp < 10) {
    const coatMult = a.coatCond === 'wet_matted' ? 1.22 : (a.coatCond === 'mud_wet' ? 1.15 : (a.coatCond === 'mud_lower' ? 1.06 : 1.0));
    const coldDeg = Math.max(0, 10 - temp);
    const windFactor = Math.min(0.18, wind * 0.006);
    const hairShield = Math.min(0.08, (hair - 1) * 0.015);
    const acclimAdj = prevTemp < temp ? -0.02 : 0;
    coldAdd = Math.max(0, Math.min(0.35, (coldDeg * 0.008 * coatMult) + windFactor - hairShield + acclimAdj));
    nelMaint *= (1 + coldAdd);
  }

  // Grazing / walking activity energy
  let walkGrazeMcal = 0;
  let totalKm = 0;
  if (a.grazing) {
    const distM = Math.max(0, Number(a.grazeDist) || 0);
    const trips = Math.max(0, Number(a.grazeTrips) || 0);
    totalKm = (distM * 2 * trips) / 1000;
    const walkMcal = (a.terrain === 'hilly' ? 0.00075 : 0.00045) * bw * totalKm;
    const grazeMcal = 0.0012 * bw;
    walkGrazeMcal = walkMcal + grazeMcal;
    nelMaint += walkGrazeMcal;
  }

  // NASEM 2021 Gravid Uterus growth model (k_ME_preg = 0.14, k_ME_lact = 0.66)
  const grUter = (t) => t <= 0 ? 0 : (1.825 * bda) * Math.exp(-(0.0243 - 0.0000245 * t) * (280 - t));
  const dGrUter = preg > 190 ? Math.max(0, grUter(preg) - grUter(preg - 1)) : 0;
  const nelPreg = preg > 190 ? ((dGrUter * 0.85) / 0.14) * 0.66 : 0;

  // Age-linked physiological maturity & growth allowance (only activates below 42 months; mature cows >= 42 mo stay unchanged)
  const bwMatRatio = Math.min(1.0, Math.max(0.2, bw / Math.max(bw, matureBw)));
  const ageMatRatio = Math.min(1.0, Math.max(0.25, ageMonths / 42));
  const matRatio = ageMonths < 42 ? Math.min(bwMatRatio, (bwMatRatio + ageMatRatio) / 2) : bwMatRatio;
  const autoAgeAdg = (!isHeifer && !a.useTargetAdg && ageMonths < 42)
    ? Math.min(450, Math.max(0, Math.round(((42 - ageMonths) / 18) * 280)))
    : 0;
  const activeAdg = (isHeifer || a.useTargetAdg) ? Math.max(0, numOr(a.adg, 0)) : autoAgeAdg;
  const adgKg = activeAdg / 1000;
  const nelGain = adgKg * 3.1;
  const nelReq = nelMaint + milkE + nelPreg + nelGain;

  const rdpReq = dmiReq * 95;
  const mpMilk = isLact ? milk * (prot * 10) / 0.69 : 0;
  const mpPreg = preg > 190 ? (dGrUter * 125) / 0.33 : 0;
  const bodyProtPerKgGain = 175 * (1.15 - 0.35 * matRatio);
  const mpGain = (adgKg * bodyProtPerKgGain) / 0.50;
  let mpMaint = 0, mpReq = 0, cpReq = 0;
  const forageNdfMin = isDry ? 27 : 19;
  const ndfMin = isDry ? 35 : 25;
  const nfcMax = isDry ? 36 : 44;

  let asFed = 0, dm = 0, forageDm = 0, concDm = 0, minDm = 0, cost = 0, feedCost = 0, freightCost = 0;
  let nel = 0, cp = 0, rdp = 0, ndfKg = 0, forageNdfKg = 0, forageRdNdfKg = 0, adfKg = 0, nfcKg = 0, rdNdfKg = 0, rdStarchKg = 0, eeKg = 0, ca = 0, p = 0, naKg = 0, kKg = 0, mgKg = 0, clKg = 0, sKg = 0;
  for (const it of rationItems) {
    if (it.active === false) continue;
    const f = resolveFeed(it.feedId);
    const kg = Math.max(0, Number(it.kg) || 0);
    const fDm = kg * ((Number(f.dm) || 0) / 100);
    asFed += kg; dm += fDm;
    if (f.cat === 'mineral') minDm += fDm;
    else if (f.isForage) forageDm += fDm;
    else concDm += fDm;
    const rowFeedCost = kg * (Number(f.price) || 0);
    const rowFreightCost = kg * (Number(f.freight) || 0);
    feedCost += rowFeedCost;
    freightCost += rowFreightCost;
    cost += rowFeedCost + rowFreightCost;
    nel += fDm * (Number(f.nel) || 0);
    const rowCp = fDm * ((Number(f.cp) || 0) / 100) * 1000;
    cp += rowCp; rdp += rowCp * ((Number(f.rdpPct) || 0) / 100);
    const fn = fDm * ((Number(f.ndf) || 0) / 100);
    ndfKg += fn; if (f.isForage) { forageNdfKg += fn; forageRdNdfKg += fn * (numOr(f.ndfd, 46) / 100); }
    adfKg += fDm * ((Number(f.adf) || 0) / 100);
    const rowNfc = fDm * ((Number(f.nfc) || 0) / 100);
    nfcKg += rowNfc;
    rdNdfKg += fn * (numOr(f.ndfd, 48) / 100);
    rdStarchKg += rowNfc * (Number(f.stFrac) || 0.30) * (Number(f.rdSt) || 0.72);
    ca += fDm * ((Number(f.ca) || 0) / 100) * 1000;
    p += fDm * ((Number(f.p) || 0) / 100) * 1000;
    naKg += fDm * ((Number(f.na) || 0) / 100);
    kKg += fDm * ((Number(f.k) || 0) / 100);
    mgKg += fDm * ((Number(f.mg) || 0) / 100);
    clKg += fDm * ((Number(f.cl) || 0) / 100);
    sKg += fDm * ((Number(f.s) || 0) / 100);
    eeKg += fDm * ((Number(f.ee) || 0) / 100);
  }

  const safeDm = dm > 0 ? dm : 1;
  const dietNdfPct = dm > 0 ? (ndfKg / dm) * 100 : (isDry ? 40 : 30);
  // NASEM 2021 factorial MP maintenance (EUP: 53 mg N/kg BW * 6.25, k=1.00; Scurf: 0.20*BW^0.60*0.85/0.69; MFP: *0.73/0.69)
  const eup = 0.053 * 6.25 * bw;
  const scurf = 0.20 * Math.pow(bw, 0.60) * 0.85;
  const mfp = (11.62 + 0.134 * Math.max(0, dietNdfPct)) * dmiReq * 0.73;
  mpMaint = eup + (scurf / 0.69) + (mfp / 0.69);
  mpReq = mpMaint + mpMilk + mpPreg + mpGain;
  cpReq = Math.max(rdpReq + 180, mpReq / 0.65);

  // NASEM 2021 absorbed-based Ca & P requirements
  const forageShare = dm > 0 ? Math.min(1, Math.max(0, forageDm / dm)) : (isDry ? 0.80 : 0.50);
  const caAbsCoeff = forageShare * 0.40 + (1 - forageShare) * 0.60;
  const caGainAbs = adgKg * (14.5 * (1.12 - 0.30 * matRatio));
  const pGainAbs = adgKg * (8.2 * (1.10 - 0.28 * matRatio));
  const caReq = (0.90 * dmiReq + (isLact ? 1.03 * milk : 0) + (preg > 190 ? dGrUter * 9.0 : 0) + caGainAbs) / caAbsCoeff;
  const pMaintDmiCoeff = isHeifer ? 0.8 : 1.0;
  const pReq = (pMaintDmiCoeff * dmiReq + 0.0006 * bw + (isLact ? 0.90 * milk : 0) + (preg > 190 ? dGrUter * 5.0 : 0) + pGainAbs) / 0.72;

  const rup = Math.max(0, cp - rdp);
  // NASEM 2021-style saturating microbial protein synthesis (summed feed-level RDNDF & RDS)
  const rdNdf = Math.max(0.2, rdNdfKg);
  const rdStarch = Math.max(0.2, rdStarchKg);
  const micN = dm > 0 ? (100.6 + 0.12 * rdp) / ((1 + 0.45 / rdNdf) * (1 + 0.65 / rdStarch)) : 0;
  const micp = Math.min(rdp * 0.95, micN * 6.25);
  const mp = micp * 0.64 + rup * 0.80;

  const milkFromNel = isLact ? Math.max(0, (nel - nelMaint - nelPreg - nelGain) / milkNelPerKg) : 0;
  const milkFromMp = isLact ? Math.max(0, (mp - mpMaint - mpPreg - mpGain) * 0.69 / (prot * 10)) : 0;

  const fNdfPctCalc = (forageNdfKg / safeDm) * 100;
  const ndfPctCalc = (ndfKg / safeDm) * 100;
  const adfPctCalc = (adfKg / safeDm) * 100;
  const adfNdfRatio = ndfPctCalc > 0 ? Math.min(0.95, Math.max(0.40, adfPctCalc / ndfPctCalc)) : 0.65;
  const lagFill = 1 - (0.212 + 0.136 * parityP) * Math.exp(-0.053 * dim);
  // NASEM 2021 Eq. 2-2 (p. 13) physical fill DMI (weighted ration fNDFD, fallback 50% when no forage)
  const fNdfD = forageNdfKg > 0 ? Math.min(75, Math.max(25, (forageRdNdfKg / forageNdfKg) * 100)) : 50;
  const dmiFill = isLact
    ? Math.max(4, 12.0 - 0.107 * fNdfPctCalc + 8.17 * adfNdfRatio + 0.0253 * fNdfD - 0.328 * (adfNdfRatio - 0.602) * (fNdfD - 48.3) + 0.225 * milk + 0.00390 * (fNdfD - 48.3) * (milk - 33.1))
    : dmiReq;
  const eeMax = isDry ? 5.0 : 6.5;

  // Economics (IOFC, break-even milk, feed cost share) & BCS change projection
  const milkPrice = Math.max(0, numOr(a.milkPrice, 19));
  const actualMilk = isLact ? baseMilk : 0;
  const milkRevenueHead = actualMilk * milkPrice;
  const iofcHead = milkRevenueHead - cost;
  const iofcGroupDay = iofcHead * headCount;
  const iofcGroupMonth = iofcGroupDay * 30;
  const milkRevenueGroupMonth = milkRevenueHead * headCount * 30;
  const costPerMilk = (isLact && actualMilk > 0) ? cost / actualMilk : 0;
  const feedCostSharePct = (isLact && milkRevenueHead > 0) ? (cost / milkRevenueHead) * 100 : 0;
  const breakEvenMilk = (isLact && milkPrice > 0) ? cost / milkPrice : 0;
  const safetyMarginMilk = isLact ? actualMilk - breakEvenMilk : 0;
  const milkToFeedRatio = (isLact && cost > 0) ? milkRevenueHead / cost : 0;

  const nelBalance = nel - nelReq;
  const bcsUnitMcalGain = 0.137 * bw * 5.60;
  const bcsUnitMcalLoss = 0.137 * bw * 4.92;
  let bcsDirection = 'stable';
  let bcsDays = null;
  if (dm > 0.01 && Math.abs(nelBalance) >= 0.15) {
    if (nelBalance > 0) {
      bcsDirection = 'gain';
      bcsDays = Math.max(1, Math.round(bcsUnitMcalGain / nelBalance));
    } else {
      bcsDirection = 'loss';
      bcsDays = Math.max(1, Math.round(bcsUnitMcalLoss / Math.abs(nelBalance)));
    }
  }

  return {
    req: {
      dmiReq, dmiFill, nelReq, cpReq, rdpReq, mpReq, caReq, pReq,
      forageNdfMin, ndfMin, nfcMax, eeMax, targetMilk: milk, headCount, leadFactor,
      fcm, parityFactor, lagFill,
      envImpact: {
        temp,
        prevTemp,
        wind,
        coatCond: a.coatCond || 'clean',
        effHeatStress,
        nightCooling: Boolean(a.nightCooling),
        coldAdd,
        dmiPctDelta: dmiBase > 0 ? ((dmiReq / dmiBase) - 1) * 100 : 0,
        nelMaintPctDelta: nelMaintBase > 0 ? (((nelMaint - walkGrazeMcal) / nelMaintBase) - 1) * 100 : 0,
        walkGrazeMcal,
        grazing: Boolean(a.grazing),
        totalKm
      },
      ageImpact: {
        ageMonths,
        matRatio,
        effectiveAdgG: activeAdg,
        isAutoAgeGrowth: autoAgeAdg > 0,
        nelGain,
        mpGain
      }
    },
    sup: {
      asFed, dm, forageDm, concDm, minDm, cost, feedCost, freightCost, nel, cp, rdp, rup, micp, mp, ca, p,
      foragePct: dm > 0 ? (forageDm / dm) * 100 : 0,
      concPct: dm > 0 ? (concDm / dm) * 100 : 0,
      minPct: dm > 0 ? (minDm / dm) * 100 : 0,
      cpPct: dm > 0 ? (cp / (dm * 1000)) * 100 : 0,
      nelDensity: dm > 0 ? nel / dm : 0,
      ndfPct: (ndfKg / safeDm) * 100,
      forageNdfPct: (forageNdfKg / safeDm) * 100,
      adfPct: (adfKg / safeDm) * 100,
      nfcPct: (nfcKg / safeDm) * 100,
      eePct: (eeKg / safeDm) * 100,
      caPRatio: p > 0 ? ca / p : 0,
      naPct: (naKg / safeDm) * 100,
      kPct: (kKg / safeDm) * 100,
      mgPct: (mgKg / safeDm) * 100,
      clPct: (clKg / safeDm) * 100,
      sPct: (sKg / safeDm) * 100,
      dcad: dm > 0 ? (435 * ((naKg / safeDm) * 100) + 256 * ((kKg / safeDm) * 100) - 282 * ((clKg / safeDm) * 100) - 624 * ((sKg / safeDm) * 100)) : 0,
      milkFromNel, milkFromMp,
      econ: {
        milkPrice,
        actualMilk,
        milkRevenueHead,
        milkRevenueGroupMonth,
        iofcHead,
        iofcGroupDay,
        iofcGroupMonth,
        costPerMilk,
        feedCostSharePct,
        breakEvenMilk,
        safetyMarginMilk,
        milkToFeedRatio,
        nelBalance,
        bcsDays,
        bcsDirection
      }
    }
  };
}

export function evalBadge(diff, low, high, okTxt = 'Optimal', lowTxt = 'Yetersiz', highTxt = 'Fazla') {
  if (diff < low) return { text: lowTxt, cls: 'status-low' };
  if (diff > high) return { text: highTxt, cls: 'status-high' };
  return { text: okTxt, cls: 'status-ok' };
}

export function evalTierStatuses(req, sup, animalType) {
  const isLact = animalType === 'lactating';
  const isDry = animalType === 'dry';
  const hasDm = sup.dm > 0.01;
  const none = { text: 'Veri Yok', cls: 'status-neutral' };

  // 1. DMI
  const dmDiff = sup.dm - req.dmiReq;
  let dmSt;
  if (!hasDm) dmSt = none;
  else if (dmDiff >= -0.8 && dmDiff <= 1.8) dmSt = { text: 'Optimal', cls: 'status-ok' };
  else if ((dmDiff >= -2.2 && dmDiff < -0.8 && sup.nel >= req.nelReq * 0.95 && sup.mp >= req.mpReq * 0.95) || (dmDiff > 1.8 && dmDiff <= 3.0)) dmSt = { text: 'Kabul Edilebilir', cls: 'status-high' };
  else if (dmDiff < -0.8) dmSt = { text: '⚠ Artırılmalı', cls: 'status-low' };
  else dmSt = { text: '⚠ Azaltılmalı', cls: 'status-low' };

  // 2. Fiziksel Doluluk DMI (NASEM Eq. 2-2)
  const fillSt = !isLact
    ? { text: '—', cls: 'status-ok' }
    : (!hasDm ? none : (sup.dm <= req.dmiFill ? { text: 'Optimal', cls: 'status-ok' } : (sup.dm <= req.dmiFill + 1.2 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Doluluk Aşıldı', cls: 'status-low' })));

  // 3. NEl
  const nelDiff = sup.nel - req.nelReq;
  let nelSt;
  if (!hasDm) nelSt = none;
  else if (nelDiff >= -0.8 && nelDiff <= 2.2) nelSt = { text: 'Optimal', cls: 'status-ok' };
  else if ((nelDiff >= -1.8 && nelDiff < -0.8 && sup.nel >= req.nelReq * 0.90) || (nelDiff > 2.2 && nelDiff <= 4.0)) nelSt = { text: 'Kabul Edilebilir', cls: 'status-high' };
  else if (nelDiff < -0.8) nelSt = { text: '⚠ Artırılmalı', cls: 'status-low' };
  else nelSt = { text: '⚠ Azaltılmalı', cls: 'status-low' };

  // 4. MP
  const mpDiff = sup.mp - req.mpReq;
  let mpSt;
  if (!hasDm) mpSt = none;
  else if (mpDiff >= -95 && mpDiff <= 220) mpSt = { text: 'Optimal', cls: 'status-ok' };
  else if ((mpDiff >= -160 && mpDiff < -95 && sup.mp >= req.mpReq * 0.90) || (mpDiff > 220 && mpDiff <= 380)) mpSt = { text: 'Kabul Edilebilir', cls: 'status-high' };
  else if (mpDiff < -95) mpSt = { text: '⚠ Artırılmalı', cls: 'status-low' };
  else mpSt = { text: '⚠ Azaltılmalı', cls: 'status-low' };

  // 5. CP / MiCP / RDP
  const evalProt = (val, target, lowTol, highTol) => {
    if (!hasDm) return none;
    const diff = val - target;
    if (diff >= lowTol && diff <= highTol) return { text: 'Optimal', cls: 'status-ok' };
    if (diff < lowTol) return val >= target * 0.85 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' };
    return val <= target * 1.25 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: 'Yüksek', cls: 'status-high' };
  };
  const cpSt = evalProt(sup.cp, req.cpReq, -150, 350);
  const micpSt = evalProt(sup.micp, req.rdpReq * 0.9, -120, 300);
  const rdpSt = evalProt(sup.rdp, req.rdpReq, -100, 240);

  // 6. Fiber & NFC & EE
  const fNdfSt = !hasDm ? none : (sup.forageNdfPct >= req.forageNdfMin ? { text: 'Optimal', cls: 'status-ok' } : (sup.forageNdfPct >= req.forageNdfMin - 1.5 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' }));
  const ndfSt = !hasDm ? none : (sup.ndfPct >= req.ndfMin ? { text: 'Optimal', cls: 'status-ok' } : (sup.ndfPct >= req.ndfMin - 1.5 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' }));
  const nfcSt = !hasDm ? none : (sup.nfcPct <= req.nfcMax ? { text: 'Optimal', cls: 'status-ok' } : (sup.nfcPct <= req.nfcMax + 2.0 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Azaltılmalı', cls: 'status-low' }));
  const eeSt = !hasDm ? none : (sup.eePct <= req.eeMax ? { text: 'Optimal', cls: 'status-ok' } : (sup.eePct <= req.eeMax + 0.5 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Azaltılmalı', cls: 'status-low' }));

  // 7. Minerals & DCAD
  const caSt = !hasDm ? none : (sup.ca >= req.caReq ? { text: 'Optimal', cls: 'status-ok' } : (sup.ca >= req.caReq * 0.92 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' }));
  const pSt = !hasDm ? none : (sup.p >= req.pReq ? { text: 'Optimal', cls: 'status-ok' } : (sup.p >= req.pReq * 0.92 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' }));
  const capSt = !hasDm ? none : (sup.caPRatio >= 1.2 ? { text: 'Optimal', cls: 'status-ok' } : (sup.caPRatio >= 1.1 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Artırılmalı', cls: 'status-low' }));
  const dcadSt = !hasDm
    ? none
    : (isDry
      ? (sup.dcad < -250 ? { text: '⚠ Kritik Düşük', cls: 'status-low' } : (sup.dcad <= 50 ? { text: 'Optimal', cls: 'status-ok' } : (sup.dcad <= 100 ? { text: 'Kabul Edilebilir', cls: 'status-high' } : { text: '⚠ Yüksek (Anyonik?)', cls: 'status-low' })))
      : (sup.dcad >= 200 && sup.dcad <= 450 ? { text: 'Optimal', cls: 'status-ok' } : ((sup.dcad >= 150 && sup.dcad < 200) || (sup.dcad > 450 && sup.dcad <= 520) ? { text: 'Kabul Edilebilir', cls: 'status-high' } : (sup.dcad < 150 ? { text: '⚠ Artırılmalı', cls: 'status-low' } : { text: '⚠ Azaltılmalı', cls: 'status-low' }))));

  return { dmSt, fillSt, nelSt, mpSt, cpSt, micpSt, rdpSt, fNdfSt, ndfSt, nfcSt, eeSt, caSt, pSt, capSt, dcadSt };
}

export function buildBalanceRows(req, sup, animalType) {
  const isLact = animalType === 'lactating';
  const isDry = animalType === 'dry';
  const st = evalTierStatuses(req, sup, animalType);
  const dcadTarget = isDry ? 0 : 300;
  return [
    ['Kuru Madde Tüketimi (DMI)', 'kg/gün', req.dmiReq, sup.dm, 2, st.dmSt],
    ...(isLact ? [['Fiziksel Doluluk DMI (NASEM Eq. 2-2)', 'kg/gün', req.dmiFill, sup.dm, 2, st.fillSt]] : []),
    ['Net Enerji Laktasyon (NEl)', 'Mcal/gün', req.nelReq, sup.nel, 2, st.nelSt],
    ['Metabolize Protein (MP)', 'g/gün', req.mpReq, sup.mp, 0, st.mpSt],
    ['Ham Protein (CP)', 'g/gün', req.cpReq, sup.cp, 0, st.cpSt],
    ['Mikrobiyal Protein (MiCP)', 'g/gün', req.rdpReq * 0.9, sup.micp, 0, st.micpSt],
    ['Rumen Bozunabilir Protein (RDP)', 'g/gün', req.rdpReq, sup.rdp, 0, st.rdpSt],
    ['Kaba Yem NDF (min)', '% KM', req.forageNdfMin, sup.forageNdfPct, 1, st.fNdfSt],
    ['Toplam NDF (min)', '% KM', req.ndfMin, sup.ndfPct, 1, st.ndfSt],
    ['NFC (maks)', '% KM', req.nfcMax, sup.nfcPct, 1, st.nfcSt],
    ['Ham Yağ / EE (maks)', '% KM', req.eeMax, sup.eePct, 2, st.eeSt],
    ['Kalsiyum (Ca)', 'g/gün', req.caReq, sup.ca, 1, st.caSt],
    ['Fosfor (P)', 'g/gün', req.pReq, sup.p, 1, st.pSt],
    ['Ca / P Oranı (min 1,20)', 'oran', 1.2, sup.caPRatio, 2, st.capSt],
    ['DCAD (Na+K−Cl−S)', 'mEq/kg', dcadTarget, sup.dcad, 0, st.dcadSt]
  ];
}

export function getBalanceSuggestions(req, sup, animalType, items) {
  const isDryNow = animalType === 'dry';
  const rationItems = Array.isArray(items) ? items : [];
  const hasFeed = (id) => rationItems.some(x => x.active !== false && x.feedId === id);
  const suggestions = [];

  if (!isDryNow && sup.dcad < 200 && !hasFeed('soda') && !hasFeed('k2co3')) {
    suggestions.push({
      feedId: 'soda',
      kg: 0.15,
      label: '+ Sodyum Bikarbonat (Soda) Ekle ve Dengele',
      reasonType: 'dcad',
      currentVal: sup.dcad,
      targetVal: 200
    });
  }
  if ((sup.ca < req.caReq * 0.95 || sup.caPRatio < 1.2) && !hasFeed('limestone')) {
    suggestions.push({
      feedId: 'limestone',
      kg: 0.10,
      label: '+ Mermer Tozu (CaCO₃) Ekle ve Dengele',
      reasonType: 'ca',
      currentVal: sup.ca,
      targetVal: req.caReq
    });
  }
  if (sup.p < req.pReq * 0.95 && !hasFeed('dcp') && !hasFeed('mcp')) {
    suggestions.push({
      feedId: 'dcp',
      kg: 0.08,
      label: '+ Dikalsiyum Fosfat (DCP) Ekle ve Dengele',
      reasonType: 'p',
      currentVal: sup.p,
      targetVal: req.pReq
    });
  }
  if ((sup.forageNdfPct < req.forageNdfMin || sup.ndfPct < req.ndfMin) && !hasFeed('alfalfa_hay') && !hasFeed('wheat_straw')) {
    suggestions.push({
      feedId: 'alfalfa_hay',
      kg: 2.0,
      label: '+ Yonca Kuru Otu Ekle ve Dengele',
      reasonType: 'forageNdf',
      currentVal: sup.forageNdfPct,
      targetVal: req.forageNdfMin
    });
  }
  return suggestions;
}

/**
 * Pure ration-aware advisory generator for interactive chart bars & slices.
 * Inspects actual feeds in `items` to give concrete, actionable Turkish recommendations.
 */
export function getMetricAdvice(metricKey, req, sup, animalType, items, feeds) {
  const resolveFeed = buildFeedLookup(feeds);
  const rationRows = (Array.isArray(items) ? items : [])
    .filter(it => it && it.active !== false)
    .map(it => ({ kg: Math.max(0, Number(it.kg) || 0), f: resolveFeed(it.feedId) }))
    .filter(x => x.f && x.f.id);

  const st = evalTierStatuses(req, sup, animalType);
  const isDry = animalType === 'dry';
  const isLact = animalType === 'lactating';
  const hasDm = sup.dm > 0.01;
  const fN = (n, d = 1) => Number.isFinite(n) ? n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';

  const byCat = (fn) => rationRows.filter(x => fn(x.f)).sort((a, b) => b.kg - a.kg).map(x => x.f.name);
  const joinNames = (arr, fallback) => arr.length > 0 ? arr.slice(0, 3).join(', ') : fallback;
  const forageNames = joinNames(byCat(f => f.isForage), 'mısır silajı / yonca / kuru ot');
  const energyNames = joinNames(byCat(f => f.cat === 'energy' || f.cat === 'compound'), 'arpa / mısır / karma yem');
  const proteinNames = joinNames(byCat(f => f.cat === 'protein' || f.cat === 'byproduct' || (f.cp >= 20 && !f.isForage)), 'soya küspesi / ayçiçeği / DDGS');
  const fatNames = joinNames(byCat(f => (Number(f.ee) || 0) >= 8), 'bitkisel yağ / by-pass yağ / tam yağlı soya');
  const hasFeed = (id) => rationRows.some(x => x.f.id === id);

  if (!hasDm) {
    return {
      key: metricKey,
      title: 'Rasyon Verisi Yok',
      status: { text: 'Veri Yok', cls: 'status-neutral' },
      summary: 'Önce "2. Rasyon Bileşenleri" sekmesinden en az birkaç kaba ve kesif yem ekleyin.',
      actions: ['Kaba yem (ör. Mısır Silajı, Yonca Kuru Otu) ve enerji/protein kaynağı ekleyin.']
    };
  }

  switch (metricKey) {
    case 'dmi': {
      const diff = sup.dm - req.dmiReq;
      const fillWarn = isLact && sup.dm > req.dmiFill;
      const actions = [];
      if (diff < -0.8) {
        actions.push(`Mevcut rasyondaki kaba veya enerji yemlerini (${forageNames}, ${energyNames}) kademeli artırın.`);
        actions.push('Kuru madde tüketimi düşükse yaş silaj payını çok yükseltmeden kaliteli kuru ot veya pancar posası ekleyerek lezzet ve doluluk dengesini iyileştirin.');
      } else if (diff > 1.8 || fillWarn) {
        actions.push(`Fiziksel doluluk veya tüketim hedefi aşıldı; ${forageNames} içindeki hacimli/düşük sindirilebilir kaba yem miktarını hafifçe düşürün.`);
        actions.push('Aynı enerjiyi daha düşük kuru madde ile karşılamak için enerji yoğunluğu yüksek tahıl/karma yem payını optimize edin.');
      } else {
        actions.push('Kuru madde tüketimi ve rumen doluluk dengesi sağlıklı aralıktadır.');
      }
      return {
        key: 'dmi',
        title: 'Kuru Madde Tüketimi (DMI)',
        status: fillWarn ? st.fillSt : st.dmSt,
        summary: `Mevcut: ${fN(sup.dm, 2)} kg/gün · Hedef: ${fN(req.dmiReq, 2)} kg/gün${isLact ? ` (Eq. 2-2 doluluk sınırı: ${fN(req.dmiFill, 2)} kg)` : ''}.`,
        actions
      };
    }
    case 'nel': {
      const diff = sup.nel - req.nelReq;
      const actions = [];
      if (diff < -0.8) {
        actions.push(`Enerji açığı (${fN(diff, 2)} Mcal): mevcut rasyondaki ${energyNames} miktarını artırın.`);
        actions.push('Diyet NFC oranı %44 sınırına yakınsa tahıl yerine korunmuş yağ (by-pass yağ) veya şeker pancarı posası değerlendirin.');
      } else if (diff > 2.2) {
        actions.push(`Enerji fazlası (+${fN(diff, 2)} Mcal): ${energyNames} payını hafif düşürerek yem maliyetini ve yağlanma riskini azaltabilirsiniz.`);
      } else {
        actions.push('Günlük Net Enerji (NEl) arzı hedeflenen süt/bakım ihtiyacını dengeli şekilde karşılıyor.');
      }
      return {
        key: 'nel',
        title: 'Net Enerji Laktasyon (NEl)',
        status: st.nelSt,
        summary: `Mevcut: ${fN(sup.nel, 2)} Mcal/gün · Hedef: ${fN(req.nelReq, 2)} Mcal/gün (Fark: ${diff >= 0 ? '+' : ''}${fN(diff, 2)} Mcal).`,
        actions
      };
    }
    case 'mp': {
      const diff = sup.mp - req.mpReq;
      const actions = [];
      if (diff < -95) {
        actions.push(`Protein açığı (${fN(diff, 0)} g MP): mevcut rasyondaki ${proteinNames} miktarını artırın.`);
        actions.push('Süt verimi yüksekse RUP (by-pass protein) oranı yüksek soya küspesi, korunmuş soya veya kan unu/DDGS ekleyin.');
      } else if (diff > 220) {
        actions.push(`Protein fazlası (+${fN(diff, 0)} g MP): ${proteinNames} miktarını azaltarak azot kaybını ve maliyeti düşürebilirsiniz.`);
      } else {
        actions.push('Metabolize edilebilir protein (MP) arzı hayvanın verim ve doku gereksinimiyle uyumludur.');
      }
      return {
        key: 'mp',
        title: 'Metabolize Protein (MP)',
        status: st.mpSt,
        summary: `Mevcut: ${fN(sup.mp, 0)} g/gün · Hedef: ${fN(req.mpReq, 0)} g/gün (MiCP: ${fN(sup.micp, 0)} g, RUP: ${fN(sup.rup, 0)} g).`,
        actions
      };
    }
    case 'forageNdf': {
      const actions = [];
      if (sup.forageNdfPct < req.forageNdfMin) {
        actions.push(`Kaba yem lif oranı düşük (%${fN(sup.forageNdfPct, 1)} < %${req.forageNdfMin}): ${forageNames} miktarını artırarak geviş getirmeyi destekleyin.`);
        actions.push('Kaba yem artırılamıyorsa küçük miktar buğday samanı veya yonca kuru otu ekleyin ve tahıl yükünü kontrol edin.');
      } else {
        actions.push(`Kaba yem NDF düzeyi (%${fN(sup.forageNdfPct, 1)}) rumen sağlığı ve tamponlama için güvenli alt sınırın (%${req.forageNdfMin}) üzerindedir.`);
      }
      return {
        key: 'forageNdf',
        title: 'Kaba Yem NDF (% KM)',
        status: st.fNdfSt,
        summary: `Mevcut: %${fN(sup.forageNdfPct, 1)} KM · Minimum sınır: ≥ %${fN(req.forageNdfMin, 0)} KM (Toplam NDF: %${fN(sup.ndfPct, 1)}).`,
        actions
      };
    }
    case 'nfc': {
      const actions = [];
      if (sup.nfcPct > req.nfcMax) {
        actions.push(`Yüksek NFC/nişasta yükü (%${fN(sup.nfcPct, 1)} > %${req.nfcMax}): ${energyNames} miktarını azaltıp ${forageNames} veya soya kabuğu/pancar posası gibi lif kaynakları ekleyin.`);
        if (!hasFeed('soda')) actions.push('Subakut rumen asidozu (SARA) riskine karşı 0,15–0,25 kg Sodyum Bikarbonat (Soda) ilave etmeyi değerlendirin.');
      } else {
        actions.push(`NFC oranı (%${fN(sup.nfcPct, 1)}) güvenli üst sınır (≤ %${req.nfcMax}) içerisindedir.`);
      }
      return {
        key: 'nfc',
        title: 'Nişasta ve Şeker (NFC % KM)',
        status: st.nfcSt,
        summary: `Mevcut: %${fN(sup.nfcPct, 1)} KM · Maksimum sınır: ≤ %${fN(req.nfcMax, 0)} KM.`,
        actions
      };
    }
    case 'ca': {
      const actions = [];
      if (sup.ca < req.caReq) {
        actions.push(`Kalsiyum eksik (${fN(sup.ca, 1)} / ${fN(req.caReq, 1)} g): ${hasFeed('limestone') ? 'Mermer Tozu (CaCO₃)' : 'Mermer Tozu (CaCO₃) veya Yonca Kuru Otu'} miktarını artırın.`);
        if (sup.caPRatio < 1.2) actions.push(`Ca/P oranı (${fN(sup.caPRatio, 2)}) 1,20 altında kalmaması için fosfor eklemeden kalsiyum kaynağını yükseltin.`);
      } else {
        actions.push(`Kalsiyum arzı yeterli ve Ca/P oranı (${fN(sup.caPRatio, 2)}) sağlıklı aralıktadır.`);
      }
      return {
        key: 'ca',
        title: 'Kalsiyum (Ca)',
        status: st.caSt,
        summary: `Mevcut: ${fN(sup.ca, 1)} g/gün · Hedef: ${fN(req.caReq, 1)} g/gün · Ca/P: ${fN(sup.caPRatio, 2)}.`,
        actions
      };
    }
    case 'p': {
      const actions = [];
      if (sup.p < req.pReq) {
        actions.push(`Fosfor açığı (${fN(sup.p, 1)} / ${fN(req.pReq, 1)} g): ${hasFeed('dcp') || hasFeed('mcp') ? 'DCP/MCP miktarını' : 'Dikalsiyum Fosfat (DCP) veya buğday kepeği/DDGS gibi yan ürünleri'} artırın.`);
      } else {
        actions.push('Fosfor düzeyi fizyolojik gereksinimi karşılıyor; aşırı fosfor gübre yükünden kaçınılıyor.');
      }
      return {
        key: 'p',
        title: 'Fosfor (P)',
        status: st.pSt,
        summary: `Mevcut: ${fN(sup.p, 1)} g/gün · Hedef: ${fN(req.pReq, 1)} g/gün · Ca/P: ${fN(sup.caPRatio, 2)}.`,
        actions
      };
    }
    case 'ee': {
      const actions = [];
      if (sup.eePct > req.eeMax) {
        actions.push(`Toplam ham yağ (%${fN(sup.eePct, 2)}) sınırın (%${fN(req.eeMax, 1)}) üzerinde: ${fatNames} miktarını düşürün.`);
        actions.push('Aşırı sıvı/doymamış yağ rumen lif sindirimini baskılar; toplam yağ içinde korunmuş yağ dışındaki ek yağı sınırlayın.');
      } else {
        actions.push(`Rasyon ham yağ düzeyi (%${fN(sup.eePct, 2)}) rumen mikrobiyotası için güvenli sınır (≤ %${fN(req.eeMax, 1)}) içindedir.`);
      }
      return {
        key: 'ee',
        title: 'Ham Yağ (EE % KM)',
        status: st.eeSt,
        summary: `Mevcut: %${fN(sup.eePct, 2)} KM · Üst sınır: ≤ %${fN(req.eeMax, 1)} KM.`,
        actions
      };
    }
    case 'dcad': {
      const actions = [];
      if (isDry) {
        if (sup.dcad > 50) {
          actions.push(`Kuru dönem DCAD yüksek (${sup.dcad >= 0 ? '+' : ''}${fN(sup.dcad, 0)} mEq/kg): süt humması riskini azaltmak için potasyumu yüksek kaba yemleri (yonca, taze ot) kısıtlayın.`);
          actions.push('Doğuma 21 gün kala anyonik tuz veya düşük potasyumlu saman/mısır silajı ile DCAD değerini −150…0 aralığına çekin.');
        } else if (sup.dcad < -250) {
          actions.push(`Kritik düşük DCAD (${fN(sup.dcad, 0)} mEq/kg): aşırı metabolik asidoz riskine karşı anyonik tuz miktarını azaltın.`);
        } else {
          actions.push('Kuru dönem/geçiş elektrolit dengesi (DCAD) güvenli aralıktadır.');
        }
      } else {
        if (sup.dcad < 200) {
          actions.push(`Sağmal DCAD düşük (${sup.dcad >= 0 ? '+' : ''}${fN(sup.dcad, 0)} mEq/kg < +200): ${hasFeed('soda') ? 'Sodyum Bikarbonat (Soda) veya Potasyum Karbonat (K₂CO₃) miktarını artırın.' : 'rasyona Sodyum Bikarbonat (Soda, 0,15–0,25 kg) veya Potasyum Karbonat ekleyin.'}`);
          actions.push('Özellikle sıcak stresinde yüksek DCAD (+250…+400 mEq/kg) kuru madde tüketimini ve süt yağını destekler.');
        } else if (sup.dcad > 450) {
          actions.push(`Sağmal DCAD yüksek (+${fN(sup.dcad, 0)} mEq/kg): yüksek potasyumlu kaba yemleri veya ek alkali tamponlayıcıları dengeleyin.`);
        } else {
          actions.push('Sağmal dönem DCAD dengesi ideal tamponlama aralığındadır (+200…+450 mEq/kg KM).');
        }
      }
      return {
        key: 'dcad',
        title: 'Elektrolit Dengesi (DCAD)',
        status: st.dcadSt,
        summary: `Mevcut: ${sup.dcad >= 0 ? '+' : ''}${fN(sup.dcad, 0)} mEq/kg KM · Hedef: ${isDry ? '−150…+50 mEq/kg' : '+200…+450 mEq/kg'}.`,
        actions
      };
    }
    case 'struct_forage':
    case 'struct_conc':
    case 'struct_min': {
      const fPct = sup.foragePct;
      const cPct = sup.concPct;
      const mPct = sup.minPct;
      const isOk = fPct >= (isDry ? 65 : 40) && cPct <= (isDry ? 35 : 58);
      const actions = [];
      if (fPct < (isDry ? 65 : 40)) {
        actions.push(`Kaba yem payı düşük (%${fN(fPct, 1)}): sağmalda genellikle %40–60, kuruda %65–85 kaba yem hedeflenir; ${forageNames} payını artırın.`);
      } else if (cPct > (isDry ? 35 : 58)) {
        actions.push(`Kesif yem yoğunluğu yüksek (%${fN(cPct, 1)}): asidoz riskine karşı ${energyNames} miktarını düşürüp kaliteli kaba yem ekleyin.`);
      } else {
        actions.push(`Kaba / Kesif / Mineral dengesi (%${fN(fPct, 1)} / %${fN(cPct, 1)} / %${fN(mPct, 1)}) fizyolojik dönem için dengelidir.`);
      }
      return {
        key: metricKey,
        title: 'Rasyon Yapısı (Kaba / Kesif / Mineral % KM)',
        status: isOk ? { text: 'Optimal', cls: 'status-ok' } : { text: 'Kabul Edilebilir', cls: 'status-high' },
        summary: `Kaba: %${fN(fPct, 1)} (${fN(sup.forageDm, 2)} kg KM) · Kesif: %${fN(cPct, 1)} (${fN(sup.concDm, 2)} kg KM) · Mineral: %${fN(mPct, 1)}.`,
        actions
      };
    }
    default:
      return getMetricAdvice('dmi', req, sup, animalType, items, feeds);
  }
}

/**
 * Pure 3-phase coordinate-descent auto-balancer for NASEM (2021) ration targets.
 * Clones `items` internally so caller arrays/objects are never mutated.
 */
export function autoBalanceRation({ animal, items, feeds }) {
  const workItems = (Array.isArray(items) ? items : []).map(it => ({ ...it }));
  const resolveFeed = buildFeedLookup(feeds);
  const runCalc = () => calculateRation(animal, workItems, feeds);

  const movable = workItems
    .map((it, idx) => ({ idx, it, f: resolveFeed(it.feedId) }))
    .filter(x => x.it.active !== false && x.f && x.f.cat !== 'mineral');

  if (movable.length < 2) {
    return { ok: false, reason: 'insufficient_feeds', items: workItems };
  }

  const bwScale = Math.max(0.5, (numOr(animal.bw, 650)) / 650);
  const TUNABLE_MINERALS = {
    soda: { min: 0, max: +(0.30 * bwScale).toFixed(2) },
    k2co3: { min: 0, max: +(0.25 * bwScale).toFixed(2) },
    limestone: { min: 0, max: +(0.30 * bwScale).toFixed(2) },
    dcp: { min: 0, max: +(0.25 * bwScale).toFixed(2) },
    mcp: { min: 0, max: +(0.20 * bwScale).toFixed(2) },
    salt: { min: 0.03, max: +(0.12 * bwScale).toFixed(2) }
  };
  const tunableMin = workItems
    .map((it, idx) => ({ idx, it, f: resolveFeed(it.feedId), bounds: TUNABLE_MINERALS[it.feedId] }))
    .filter(x => x.it.active !== false && x.f && x.bounds);

  const maxFor = (f) => {
    if (f.id === 'urea' || f.id === 'slow_urea') return Math.floor((runCalc().req.dmiReq * 0.005) / Math.max(0.5, (Number(f.dm) || 99) / 100) * 1000) / 1000;
    if (f.id === 'veg_oil' || f.id === 'bypass_fat' || f.id === 'propylene_glycol') return +(0.5 * bwScale).toFixed(2);
    if (f.id === 'glycerol') return +(1.0 * bwScale).toFixed(2);
    if (f.id === 'blood_meal') return +(0.8 * bwScale).toFixed(2);
    if (f.isForage) return Number(f.dm) < 50 ? 36 : 18;
    if (f.cat === 'protein') return 4.5;
    if (f.cat === 'byproduct') return 12;
    if (f.cat === 'compound' || f.cat === 'energy') return 14;
    return 12;
  };

  const score = () => {
    const { req, sup } = runCalc();
    if (sup.dm <= 0.1) return 1e9;
    const dmiErr = (sup.dm - req.dmiReq) / Math.max(1, req.dmiReq);
    const nelErr = (sup.nel - req.nelReq) / Math.max(1, req.nelReq);
    const mpErr = (sup.mp - req.mpReq) / Math.max(1, req.mpReq);
    const fNdfDef = Math.max(0, (req.forageNdfMin - sup.forageNdfPct) / Math.max(1, req.forageNdfMin));
    const ndfDef = Math.max(0, (req.ndfMin - sup.ndfPct) / Math.max(1, req.ndfMin));
    const nfcExc = Math.max(0, (sup.nfcPct - req.nfcMax) / Math.max(1, req.nfcMax));
    const totalNpn = workItems.filter(x => x.active !== false && (x.feedId === 'urea' || x.feedId === 'slow_urea')).reduce((s, x) => s + Math.max(0, Number(x.kg) || 0), 0);
    const totalFat = workItems.filter(x => x.active !== false && (x.feedId === 'veg_oil' || x.feedId === 'bypass_fat')).reduce((s, x) => s + Math.max(0, Number(x.kg) || 0), 0);
    const isDryNow = animal.type === 'dry';
    const eeMax = isDryNow ? 5.0 : 6.5;
    const caDef = Math.max(0, (req.caReq - sup.ca) / Math.max(1, req.caReq));
    const pDef = Math.max(0, (req.pReq - sup.p) / Math.max(1, req.pReq));
    const capDef = sup.caPRatio < 1.2 ? (1.2 - sup.caPRatio) / 1.2 : 0;
    const eeExc = Math.max(0, (sup.eePct - eeMax) / eeMax);
    const dcadPen = isDryNow
      ? (sup.dcad < -250 ? Math.pow((-250 - sup.dcad) / 100, 2) * 16 : (sup.dcad > 50 ? Math.pow((sup.dcad - 50) / 100, 2) * 8 : 0))
      : (sup.dcad < 200 ? Math.pow((200 - sup.dcad) / 100, 2) * 6 : (sup.dcad > 450 ? Math.pow((sup.dcad - 450) / 100, 2) * 6 : 0));
    const npnPen = Math.max(0, totalNpn - req.dmiReq * 0.005) * 800;
    const fatPen = Math.max(0, totalFat - 0.50 * bwScale) * 200;
    const fillExc = (!isDryNow && animal.type === 'lactating' && sup.dm > req.dmiFill) ? Math.max(0, (sup.dm - req.dmiFill) / Math.max(1, req.dmiFill)) : 0;
    const costNorm = sup.cost / Math.max(1, req.dmiReq * 15);
    return (
      12.0 * nelErr * nelErr +
      10.0 * mpErr * mpErr +
      6.0 * dmiErr * dmiErr +
      28.0 * fNdfDef * fNdfDef +
      18.0 * ndfDef * ndfDef +
      22.0 * nfcExc * nfcExc +
      22.0 * fillExc * fillExc +
      18.0 * eeExc * eeExc +
      12.0 * caDef * caDef +
      12.0 * pDef * pDef +
      10.0 * capDef * capDef +
      dcadPen +
      npnPen +
      fatPen +
      0.015 * costNorm
    );
  };

  let bestScore = score();
  const optimizeGroup = (group, stepList, maxIters, minFn, maxFn) => {
    for (const step of stepList) {
      for (let iter = 0; iter < maxIters; iter++) {
        let improved = false;
        for (const item of group) {
          const it = workItems[item.idx];
          const orig = Number(it.kg) || 0;
          const lo = minFn(item);
          const hi = maxFn(item);
          for (const delta of [step, -step]) {
            const cand = Math.round(Math.min(hi, Math.max(lo, orig + delta)) * 100) / 100;
            if (cand === orig) continue;
            it.kg = cand;
            const s = score();
            if (s < bestScore - 1e-6) {
              bestScore = s;
              improved = true;
              break;
            } else {
              it.kg = orig;
            }
          }
        }
        if (!improved) break;
      }
    }
  };

  // Quick initial scale toward DMI target (keeps minerals fixed)
  const init = runCalc();
  const flexDm = init.sup.dm - init.sup.minDm;
  const targetFlexDm = Math.max(1, init.req.dmiReq - init.sup.minDm);
  if (flexDm > 0.2) {
    const ratio = Math.min(2.5, Math.max(0.35, targetFlexDm / flexDm));
    for (const m of movable) {
      const cap = maxFor(m.f);
      workItems[m.idx].kg = Math.min(cap, Math.max(0, (Number(workItems[m.idx].kg) || 0) * ratio));
    }
    bestScore = score();
  }

  // 3-phase coordinate descent: macro feeds -> tunable minerals -> polish pass
  optimizeGroup(movable, [1.0, 0.5, 0.25, 0.1], 40, () => 0, (m) => maxFor(m.f));
  if (tunableMin.length > 0) {
    optimizeGroup(tunableMin, [0.05, 0.02, 0.01], 30, (m) => m.bounds.min, (m) => m.bounds.max);
    optimizeGroup(movable, [0.25, 0.1], 20, () => 0, (m) => maxFor(m.f));
    optimizeGroup(tunableMin, [0.02, 0.01], 20, (m) => m.bounds.min, (m) => m.bounds.max);
  }

  // Round safely (keep 0.001 kg floor for NPN additives, enforce hard combined urea+SRU DM cap)
  for (const m of movable) {
    const cap = maxFor(m.f);
    const raw = Number(workItems[m.idx].kg) || 0;
    const rounded = (m.f.id === 'urea' || m.f.id === 'slow_urea')
      ? Math.floor(raw * 1000 + 1e-9) / 1000
      : (cap < 1.5 ? Math.floor(raw * 100 + 1e-6) / 100 : Math.round(raw * 10) / 10);
    workItems[m.idx].kg = Math.min(cap, Math.max(0, rounded));
  }
  for (const m of tunableMin) {
    const raw = Number(workItems[m.idx].kg) || 0;
    workItems[m.idx].kg = Math.min(m.bounds.max, Math.max(m.bounds.min, Math.round(raw * 100) / 100));
  }

  // Hard combined urea + SRU dry-matter cap (<= 0.5% DMI)
  const npnItems = workItems.filter(x => x.active !== false && (x.feedId === 'urea' || x.feedId === 'slow_urea'));
  if (npnItems.length > 0) {
    const maxNpnDm = runCalc().req.dmiReq * 0.005;
    const curNpnDm = npnItems.reduce((s, x) => s + Math.max(0, Number(x.kg) || 0) * ((Number(resolveFeed(x.feedId).dm) || 99) / 100), 0);
    if (curNpnDm > maxNpnDm && curNpnDm > 0) {
      const factor = maxNpnDm / curNpnDm;
      npnItems.forEach(x => { x.kg = Math.floor((Math.max(0, Number(x.kg) || 0) * factor) * 1000) / 1000; });
    }
  }

  const { req, sup } = runCalc();
  const nelPct = Math.round((sup.nel / Math.max(0.1, req.nelReq)) * 100);
  const mpPct = Math.round((sup.mp / Math.max(1, req.mpReq)) * 100);
  const isDryNow = animal.type === 'dry';
  const caPctReq = (sup.ca / Math.max(1, req.caReq)) * 100;
  const pPctReq = (sup.p / Math.max(1, req.pReq)) * 100;
  const eeMax = isDryNow ? 5.0 : 6.5;
  const dcadOut = isDryNow ? (sup.dcad <= -250 || sup.dcad > 100) : (sup.dcad < 200 || sup.dcad > 450);
  const hasAnionicSalt = workItems.some(x => x.active !== false && x.feedId === 'anionic_salt' && (Number(x.kg) || 0) > 0);
  const partial = (
    nelPct < 90 || nelPct > 110 ||
    mpPct < 90 || mpPct > 110 ||
    sup.nfcPct > req.nfcMax + 2 ||
    caPctReq < 90 ||
    pPctReq < 90 ||
    sup.caPRatio < 1.2 ||
    sup.eePct > eeMax ||
    dcadOut ||
    (animal.type === 'lactating' && sup.dm > req.dmiFill)
  );

  return {
    ok: true,
    items: workItems,
    req,
    sup,
    summary: { nelPct, mpPct, isDryNow, caPctReq, pPctReq, eeMax, dcadOut, partial, hasAnionicSalt }
  };
}

/**
 * Pure TMR / mixer-wagon batch loading plan with loading order, cumulative scale weights,
 * hand-weigh flags for small micro-ingredients, and target-DM water addition.
 */
export function buildTmrBatchPlan({ animal, items, feeds, feedingsPerDay = 2, targetTmrDmPct = 0, fixedBatchKg = 0 }) {
  const resolveFeed = buildFeedLookup(feeds);
  const heads = Math.max(1, Math.round(Number(animal?.headCount) || 1));
  const feedings = Math.min(6, Math.max(1, Math.round(Number(feedingsPerDay) || 2)));
  const fixedKg = Math.max(0, Number(fixedBatchKg) || 0);
  const targetDm = Math.max(0, Number(targetTmrDmPct) || 0);

  const activeItems = (Array.isArray(items) ? items : [])
    .filter(it => it && it.active !== false && (Number(it.kg) || 0) > 0)
    .map(it => {
      const f = resolveFeed(it.feedId);
      const kg = Math.max(0, Number(it.kg) || 0);
      const dmPct = Math.max(0, Number(f.dm) || 0);
      return { it, f, kg, dmPct, dmKg: kg * (dmPct / 100) };
    });

  const totalAsFedPerHead = activeItems.reduce((s, x) => s + x.kg, 0);
  const totalDmPerHead = activeItems.reduce((s, x) => s + x.dmKg, 0);

  let mode = 'herd';
  let batchScale = heads / feedings;
  let coveredHeads = heads / feedings;
  if (fixedKg > 0 && totalAsFedPerHead > 0) {
    mode = 'fixed';
    batchScale = fixedKg / totalAsFedPerHead;
    coveredHeads = batchScale;
  }

  const classify = (f, dmPct) => {
    if (f.cat === 'mineral') return { orderRank: 3, group: 'Mineral / Katkı' };
    if (f.isForage && dmPct >= 50) return { orderRank: 1, group: 'Kuru Kaba' };
    if (!f.isForage && dmPct >= 50) return { orderRank: 2, group: 'Kesif / Tahıl' };
    return { orderRank: 4, group: 'Sulu / Silaj' };
  };

  const ordered = activeItems.map(x => {
    const cls = classify(x.f, x.dmPct);
    const batchKg = x.kg * batchScale;
    const dailyGroupKg = x.kg * heads;
    return {
      feedId: x.f.id,
      name: x.f.name,
      orderRank: cls.orderRank,
      group: cls.group,
      dmPct: x.dmPct,
      batchKg,
      dailyGroupKg,
      handWeigh: (x.f.cat === 'mineral' || batchKg < 15),
      isWater: false
    };
  }).sort((a, b) => (a.orderRank - b.orderRank) || (b.batchKg - a.batchKg));

  let runningCum = 0;
  const steps = ordered.map((row, idx) => {
    runningCum += row.batchKg;
    return {
      stepNo: idx + 1,
      feedId: row.feedId,
      name: row.name,
      group: row.group,
      dmPct: row.dmPct,
      batchKg: row.batchKg,
      dailyGroupKg: row.dailyGroupKg,
      handWeigh: row.handWeigh,
      isWater: false,
      cumKg: runningCum
    };
  });

  const batchAsFedKg = totalAsFedPerHead * batchScale;
  const batchDmKg = totalDmPerHead * batchScale;
  const currentTmrDmPct = batchAsFedKg > 0 ? (batchDmKg / batchAsFedKg) * 100 : 0;

  let waterAddLiters = 0;
  if (targetDm > 0 && batchDmKg > 0 && currentTmrDmPct > targetDm) {
    waterAddLiters = Math.max(0, (batchDmKg / (targetDm / 100)) - batchAsFedKg);
    if (waterAddLiters > 0.05) {
      runningCum += waterAddLiters;
      steps.push({
        stepNo: steps.length + 1,
        feedId: '_water',
        name: `Su İlavesi (Hedef %${targetDm} KM)`,
        group: 'Su',
        dmPct: 0,
        batchKg: waterAddLiters,
        dailyGroupKg: mode === 'fixed' ? waterAddLiters : waterAddLiters * feedings,
        handWeigh: false,
        isWater: true,
        cumKg: runningCum
      });
    } else {
      waterAddLiters = 0;
    }
  }

  const finalBatchKg = batchAsFedKg + waterAddLiters;
  const finalTmrDmPct = finalBatchKg > 0 ? (batchDmKg / finalBatchKg) * 100 : 0;
  const dailyGroupTotalKg = totalAsFedPerHead * heads + (mode === 'fixed' ? 0 : waterAddLiters * feedings);

  return {
    mode,
    heads,
    feedings,
    fixedKg,
    coveredHeads,
    steps,
    batchAsFedKg,
    batchDmKg,
    currentTmrDmPct,
    targetTmrDmPct: targetDm,
    waterAddLiters,
    finalBatchKg,
    finalTmrDmPct,
    dailyGroupTotalKg
  };
}
