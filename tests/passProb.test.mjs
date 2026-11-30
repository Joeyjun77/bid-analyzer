import {
  PASS_PROB_MIN_N, SAFE_LINE_MIN_N, SAFE_LINE_Q,
  buildAdjHistory, resolveAdjHistory, impliedAdjOfBid, passProbPct, bidAtPassProb, passRiskSnapshot,
} from "../src/lib/passProb.js";

let bad = 0;
const eq = (got, exp, msg) => { if (got !== exp) { console.error(`XX ${msg}: got ${got} expect ${exp}`); bad++; } };
const near = (got, exp, tol, msg) => { if (got == null || Math.abs(got - exp) > tol) { console.error(`XX ${msg}: got ${got} expect ${exp}±${tol}`); bad++; } };

const TODAY = "2026-10-12";
// 발주기관 A: 사정률 −1.00 ~ +0.99 를 0.01 간격으로 200건 (균등). 유형 '지자체'.
const mk = (ag, at, n, od = "2026-01-15") => Array.from({ length: n }, (_, i) => ({ ar1: 100 + (-1 + i * 0.01), od, canonical_ag: ag, ag, at }));
const recA = mk("A시", "지자체", 200);

// 1. buildAdjHistory — 정렬·키·범위
const h = buildAdjHistory(recA, TODAY);
eq(h.ag["A시"].length, 200, "AG 200건");
eq(h.at["지자체"].length, 200, "AT 200건");
eq(h.ag["A시"][0], -1, "오름차순 최솟값");
eq(h.ag["A시"][199], 0.99, "오름차순 최댓값 (4자리 반올림으로 부동소수 오차 제거)");

// 2. 오염 입력은 조용히 제외 — null·문자열·범위 밖·제외 행·창 밖 날짜·날짜 없음
const dirty = [
  ...mk("B군", "지자체", 3),
  { ar1: null, od: "2026-01-15", canonical_ag: "B군", at: "지자체" },
  { ar1: "", od: "2026-01-15", canonical_ag: "B군", at: "지자체" },
  { ar1: "abc", od: "2026-01-15", canonical_ag: "B군", at: "지자체" },
  { ar1: 94.9, od: "2026-01-15", canonical_ag: "B군", at: "지자체" },
  { ar1: 105.1, od: "2026-01-15", canonical_ag: "B군", at: "지자체" },
  { ar1: 100.5, od: "2026-01-15", canonical_ag: "B군", at: "지자체", is_excluded: true },
  { ar1: 100.5, od: "2023-10-12", canonical_ag: "B군", at: "지자체" },   // 1,096일 전 — 창 밖
  { ar1: 100.5, od: "2023-10-13", canonical_ag: "B군", at: "지자체" },   // 1,095일 전 — 창 안
  { ar1: 100.5, od: "2026-10-13", canonical_ag: "B군", at: "지자체" },   // 미래 — 제외
  { ar1: 100.5, od: null, canonical_ag: "B군", at: "지자체" },
  { ar1: "100.25", od: "2026-01-15", canonical_ag: "B군", at: "지자체" }, // 숫자 문자열은 허용
];
const hd = buildAdjHistory(dirty, TODAY);
eq(hd.ag["B군"].length, 5, "오염 제외 후 5건 (정상 3 + 창 안 1 + 숫자 문자열 1)");
eq(buildAdjHistory([], TODAY).ag["A시"], undefined, "빈 기록");
eq(Object.keys(buildAdjHistory(null, TODAY).at).length, 0, "null 기록");
// canonical_ag가 없으면 ag로 묶는다
eq(buildAdjHistory([{ ar1: 100.1, od: "2026-01-15", ag: "C구", at: "지자체" }], TODAY).ag["C구"].length, 1, "canonical_ag 없으면 ag");

// 3. resolveAdjHistory — AG 우선, 30건 미만이면 AT, 둘 다 부족하면 null
const mixed = buildAdjHistory([...recA, ...mk("소규모군", "지자체", 29), ...mk("외딴청", "교육청", 29)], TODAY);
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "A시" }).grain, "AG", "AG 200건");
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "A시" }).n, 200, "AG n");
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "소규모군" }).grain, "AT", "29건 → AT fallback");
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "소규모군" }).n, 229, "AT n = 유형 전체");
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "없는기관" }).grain, "AT", "미등록 기관 → AT");
eq(resolveAdjHistory(mixed, { at: "교육청", canonicalAg: "외딴청" }), null, "AG·AT 모두 30건 미만 → null");
eq(resolveAdjHistory(mixed, { at: "지자체", canonicalAg: "A시" }, SAFE_LINE_MIN_N).grain, "AG", "minN=100, AG 200건");
eq(resolveAdjHistory(null, { at: "지자체", canonicalAg: "A시" }), null, "hist null");
eq(PASS_PROB_MIN_N, 30, "최소 표본 30");
// 경계: 정확히 30건이면 AG
eq(resolveAdjHistory(buildAdjHistory(mk("딱서른", "지자체", 30), TODAY), { at: "지자체", canonicalAg: "딱서른" }).grain, "AG", "30건 경계");

// 4. passProbPct — ≤ 포함, 경계
const dA = resolveAdjHistory(h, { at: "지자체", canonicalAg: "A시" });
eq(passProbPct(dA, -1.01), 0, "최솟값 미만 → 0%");
eq(passProbPct(dA, -1), 0.5, "최솟값과 같음 → 1/200 (≤ 포함)");
eq(passProbPct(dA, 0), 50.5, "0.00 이하 101건/200");
eq(passProbPct(dA, 0.99), 100, "최댓값 이상 → 100%");
eq(passProbPct(dA, 5), 100, "범위 위");
eq(passProbPct(null, 0), null, "dist null");
eq(passProbPct(dA, null), null, "사정률 null");
eq(passProbPct(dA, NaN), null, "사정률 NaN");

// 5. impliedAdjOfBid — bidC의 역산. bidC(adj) = ceil(av + (ba(1+adj/100) − av) × effFr/100)
const bidC = (adj, ba, av, effFr) => { const xp = ba * (1 + adj / 100); return av > 0 ? Math.ceil(av + (xp - av) * (effFr / 100)) : Math.ceil(xp * (effFr / 100)); };
for (const [ba, av, effFr, adj] of [[2e8, 0, 89.745, 0.1234], [5e8, 12345678, 89.745, -0.4321], [3e9, 4e8, 88.745, 0.9], [1.5e8, 0, 90.745, 0]]) {
  const b = bidC(adj, ba, av, effFr);
  near(impliedAdjOfBid({ bid: b, ba, av, effFr }), adj, 1e-5, `왕복 ba=${ba} av=${av}`);
}
eq(impliedAdjOfBid({ bid: 0, ba: 2e8, av: 0, effFr: 89.745 }), null, "bid 0");
eq(impliedAdjOfBid({ bid: 1e8, ba: 0, av: 0, effFr: 89.745 }), null, "ba 0");
eq(impliedAdjOfBid({ bid: 1e8, ba: 2e8, av: 0, effFr: 0 }), null, "effFr 0");
// 자사 점수가 낮으면(effFr↑) 같은 투찰금이 전제하는 사정률이 낮아진다 → 통과 확률 하락
const bSame = bidC(0, 2e8, 0, 89.745);
const p20 = passProbPct(dA, impliedAdjOfBid({ bid: bSame, ba: 2e8, av: 0, effFr: 89.745 }));
const p14 = passProbPct(dA, impliedAdjOfBid({ bid: bSame, ba: 2e8, av: 0, effFr: 89.745 + 6 * 0.05 }));
eq(p20 > p14, true, `점수 14는 통과 확률이 더 낮다 (${p20} > ${p14})`);

// 6. bidAtPassProb — 그 투찰금의 통과 확률이 q 이상, 1원 낮추면 q 미만일 수 있음. 왕복 ±1원
for (const [ba, av, effFr] of [[2e8, 0, 89.745], [5e8, 12345678, 89.745]]) {
  const sb = bidAtPassProb(dA, SAFE_LINE_Q, { ba, av, effFr });
  const p = passProbPct(dA, impliedAdjOfBid({ bid: sb, ba, av, effFr }));
  eq(p >= 95, true, `안전선 통과 확률 ≥95 (ba=${ba}): ${p}`);
  eq(p <= 96, true, `안전선이 과하지 않다 (ba=${ba}): ${p}`);
  eq(Number.isInteger(sb), true, "안전선은 정수(원)");
}
eq(bidAtPassProb(null, 0.95, { ba: 2e8, av: 0, effFr: 89.745 }), null, "dist null");
eq(bidAtPassProb(dA, 0.95, { ba: 0, av: 0, effFr: 89.745 }), null, "ba 0");
eq(SAFE_LINE_Q, 0.95, "안전선 분위");

// 7. passRiskSnapshot — 저장 4필드
const snap = passRiskSnapshot(h, { at: "지자체", canonicalAg: "A시", ba: 2e8, av: 0, effFr: 89.745, bid: bidC(0, 2e8, 0, 89.745), jongsim: false, withSafeLine: true });
eq(snap.disq_risk_pct, 49.5, "실격위험 = 100 − 50.5");
eq(snap.floor_risk_n, 200, "n");
eq(snap.floor_risk_grain, "AG", "grain");
eq(Number.isInteger(snap.safe_bid), true, "safe_bid 정수");
const snapA = passRiskSnapshot(h, { at: "군시설", canonicalAg: "A시", ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: false, withSafeLine: false });
eq(snapA.safe_bid, null, "withSafeLine=false → 안전선 없음");
const snapJ = passRiskSnapshot(h, { at: "LH", canonicalAg: "A시", ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: true, withSafeLine: true });
eq(snapJ.disq_risk_pct, null, "종심제 → null");
eq(snapJ.floor_risk_grain, null, "종심제 grain null");
const snapN = passRiskSnapshot(buildAdjHistory([], TODAY), { at: "지자체", canonicalAg: "A시", ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: false, withSafeLine: true });
eq(snapN.disq_risk_pct, null, "기록 없음 → null");
eq(snapN.floor_risk_n, null, "기록 없음 n null");
// 안전선은 100건 이상에서만: AG 60건이면 위험은 나오고 안전선은 AT(100건 이상)로, AT도 부족하면 null
const h60 = buildAdjHistory(mk("육십시", "수자원공사", 60), TODAY);
const snap60 = passRiskSnapshot(h60, { at: "수자원공사", canonicalAg: "육십시", ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: false, withSafeLine: true });
eq(snap60.floor_risk_grain, "AG", "60건 → 위험은 AG");
eq(snap60.safe_bid, null, "60건 → 안전선 없음(100건 미만)");
// 발주기관 60건 + 같은 유형 100건 이상: 위험은 발주기관 기준, 안전선은 기관유형 기준 — 화면이 두 기준이 다름을 표기하는 근거
const hX = buildAdjHistory([...mk("육십시", "지자체", 60), ...mk("큰시", "지자체", 140)], TODAY);
const keyX = { at: "지자체", canonicalAg: "육십시" };
eq(resolveAdjHistory(hX, keyX).grain, "AG", "위험 기준 = 발주기관(60건)");
eq(resolveAdjHistory(hX, keyX, SAFE_LINE_MIN_N).grain, "AT", "안전선 기준 = 기관유형(200건)");
eq(resolveAdjHistory(hX, keyX, SAFE_LINE_MIN_N).n, 200, "안전선 기준 n = 유형 전체");
const snapX = passRiskSnapshot(hX, { ...keyX, ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: false, withSafeLine: true });
eq(snapX.floor_risk_grain, "AG", "교차 기준: 저장 grain은 위험 쪽");
eq(Number.isInteger(snapX.safe_bid), true, "교차 기준: 안전선은 유형 기준으로 산출");
// 투찰금 없이 호출하면 위험은 비우고 기준 정보·안전선은 남긴다 (화면에 보일 투찰금을 모르는 저장 경로용)
const snapNoBid = passRiskSnapshot(h, { at: "지자체", canonicalAg: "A시", ba: 2e8, av: 0, effFr: 89.745, jongsim: false, withSafeLine: true });
eq(snapNoBid.disq_risk_pct, null, "투찰금 없음 → 위험 null");
eq(snapNoBid.floor_risk_n, 200, "투찰금 없음 → n 유지");
eq(snapNoBid.floor_risk_grain, "AG", "투찰금 없음 → grain 유지");
eq(Number.isInteger(snapNoBid.safe_bid), true, "투찰금 없음 → 안전선 유지");

// ── 예비가격 범위별 분포 (2026-11-30, 스펙 .scratch/prelim-range-passprob/spec.md §5.3) ──
const mkR = (ag, at, n, rng) => mk(ag, at, n).map(r => ({ ...r, prelim_range: rng }));
const rh = (...groups) => buildAdjHistory(groups.flat(), TODAY);
const pick = (h, key) => { const d = resolveAdjHistory(h, key); return d ? `${d.grain}:${d.n}` : "null"; };

// 범위 없는 카드는 지금과 같다
{ const h = rh(mk("X", "지자체", 40));
  eq(pick(h, { at: "지자체", canonicalAg: "X" }), "AG:40", "범위 없음 → AG 그대로");
  eq(pick(h, { at: "지자체", canonicalAg: "X", prelimRange: null }), "AG:40", "범위 null → AG 그대로"); }
// 범위가 한 가지인 기관은 꼬리표가 일부여도 AG
{ const h = rh(mkR("X", "지자체", 10, 3), mk("X", "지자체", 30));
  eq(pick(h, { at: "지자체", canonicalAg: "X", prelimRange: 3 }), "AG:40", "single-range agency keeps AG"); }
// 다른 범위 꼬리표가 5% 미만이면 단일 범위로 본다(경기도고양교육지원청 ±3 103·±2 1건)
{ const h = rh(mkR("X", "지자체", 30, 3), mkR("X", "지자체", 1, 2), mk("X", "지자체", 9));
  eq(pick(h, { at: "지자체", canonicalAg: "X", prelimRange: 3 }), "AG:40", "rare other-range tag (<5%) keeps AG"); }
// 범위 혼합 기관은 같은 범위 기관 기록
{ const h = rh(mkR("Y", "조달청", 35, 2), mkR("Y", "조달청", 35, 3));
  eq(pick(h, { at: "조달청", canonicalAg: "Y", prelimRange: 2 }), "AG_R:35", "mixed agency uses AG_R");
  eq(pick(h, { at: "조달청", canonicalAg: "Y", prelimRange: 3 }), "AG:70", "±3 card keeps old rule (mixed agency)"); }
// 혼합인데 같은 범위가 30건 미만 → 범위 전체
{ const h = rh(mkR("Z", "조달청", 5, 2), mkR("Z", "조달청", 40, 3), mkR("Q", "지자체", 55, 2));
  eq(pick(h, { at: "조달청", canonicalAg: "Z", prelimRange: 2 }), "R:60", "mixed agency thin → R"); }
// 카드 범위가 기관 평소 범위와 다르면 혼합으로 보고 범위 전체
{ const h = rh(mkR("W", "지자체", 40, 3), mkR("Q", "지자체", 55, 2));
  eq(pick(h, { at: "지자체", canonicalAg: "W", prelimRange: 2 }), "R:55", "card range differs from agency range"); }
// 기록 30건 미만 기관: 범위 있으면 기관유형 대신 범위 전체, 없으면 지금처럼 기관유형
{ const h = rh(mkR("S", "지자체", 10, 2), mkR("Q", "지자체", 40, 2));
  eq(pick(h, { at: "지자체", canonicalAg: "S", prelimRange: 2 }), "R:50", "small agency → R instead of AT");
  eq(pick(h, { at: "지자체", canonicalAg: "S" }), "AT:50", "small agency without range → AT"); }
// ±3% 카드는 기존 규칙 그대로 (2026-11-30 검증: ±3 개선 없음 −0.29% → 사용자 결정 "±2% 카드만 적용")
{ const h = rh(mkR("S", "지자체", 10, 3), mkR("W", "지자체", 40, 3));
  eq(pick(h, { at: "지자체", canonicalAg: "S", prelimRange: 3 }), "AT:50", "±3 card small agency keeps AT"); }
// 범위 전체도 30건 미만이면 null
{ const h = rh(mk("S2", "교육청", 10), mkR("T", "교육청", 20, 2));
  eq(pick(h, { at: "교육청", canonicalAg: "S2", prelimRange: 2 }), "null", "R pool too small → null"); }
// 2·3 외 값은 꼬리표·카드 범위로 치지 않는다
{ const h = rh(mkR("V", "지자체", 40, 4));
  eq(pick(h, { at: "지자체", canonicalAg: "V", prelimRange: 5 }), "AG:40", "invalid card range = 범위 없음");
  eq(pick(h, { at: "지자체", canonicalAg: "V", prelimRange: 3 }), "AG:40", "invalid record tag ignored"); }
// 저장 스냅샷은 범위를 쓰지 않는다(업로드 시점 값 고정 — 스펙 §2 비목표)
{ const h = rh(mkR("Y", "조달청", 35, 2), mkR("Y", "조달청", 35, 3));
  const base = { at: "조달청", canonicalAg: "Y", ba: 2e8, av: 0, effFr: 89.745, bid: 1.8e8, jongsim: false, withSafeLine: false };
  eq(JSON.stringify(passRiskSnapshot(h, { ...base, prelimRange: 2 })), JSON.stringify(passRiskSnapshot(h, base)), "passRiskSnapshot ignores prelimRange");
  eq(passRiskSnapshot(h, { ...base, prelimRange: 2 }).floor_risk_grain, "AG", "스냅샷 grain AG"); }

console.log(bad === 0 ? "OK passProb all cases" : `FAIL ${bad}`);
process.exit(bad === 0 ? 0 : 1);
