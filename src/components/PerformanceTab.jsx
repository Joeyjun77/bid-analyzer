// 성과 탭 — 자사 성적표 (P1). 표시 전용. bidDetails·recs는 App state를 prop으로 받으며 변형하지 않는다.
// 스펙: docs/superpowers/specs/2026-10-22-bid-ops-funnel-redesign-design.md §6.4
import React, { useMemo, useState } from "react";
import { C } from "../lib/constants.js";
import { loadKeywords, saveKeywords, SMALL_PC_MAX } from "../lib/eligibility.js";
import { aggregatePerformance, NEAR_GAP_MAX } from "../lib/performance.js";
import { agencyRows } from "../lib/winProb.js";

const PASS_OK = 0.9;
const RED = "#e24b4a", GREEN = "#5dca96";
const pct = (v) => (v == null ? "—" : Math.round(v * 100) + "%");
const num4 = (v) => (v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(4));
const th = (extra) => ({ padding: "6px 8px", textAlign: "right", color: C.txd, fontWeight: 600, borderBottom: "1px solid " + C.bdr, whiteSpace: "nowrap", fontSize: 10, ...extra });
const td = (extra) => ({ padding: "6px 8px", textAlign: "right", fontFamily: "monospace", fontSize: 11, color: C.txt, whiteSpace: "nowrap", ...extra });

const CELL_COLS = [
  ["공고", (c) => c.notices],
  ["투찰", (c) => c.bids],
  ["커버리지", (c) => pct(c.coverage)],
  ["통과율", (c) => pct(c.passRate), (c) => (c.passRate == null ? C.txt : c.passRate < PASS_OK ? RED : GREEN)],
  ["하한미달", (c) => c.belowFloor],
  ["1위근접", (c) => c.nearBand],
  ["10위 이내", (c) => c.top10],
  ["1위", (c) => c.rank1],
  ["간격", (c) => num4(c.medGap)],
];

// [라벨, 값, 설명, n 표기(분모)]
const SUMMARY_CARDS = [
  ["커버리지", (s) => s.coverage, "키워드 일치 공고 중 자사가 투찰한 비율", (s) => `공고 ${s.notices}건`],
  ["통과율", (s) => s.passRate, "하한가 위에 안착한 비율 — 90% 미만이면 가정 사정률을 올려야 합니다", (s) => `투찰 ${s.n}건`],
  ["1위 근접률", (s) => s.nearRate, `통과 건 중 1위 투찰률과 ${NEAR_GAP_MAX}%p 이내였던 비율`, (s) => `통과 ${s.passed}건`],
];
const periodLabel = (months) => (months.length ? `${months[months.length - 1]}~${months[0]}` : "업로드 없음");
const quarterLabel = (q) => `${q.slice(0, 4)}년 ${Math.floor((Number(q.slice(5, 7)) - 1) / 3) + 1}분기`;
const pct2 = (v) => Number(v).toFixed(2) + "%";
const tableBox = { overflowX: "auto", background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8 };
const secTitle = { fontSize: 13, fontWeight: 700, color: C.txt, margin: "20px 0 6px" };
const note = { marginTop: 6, fontSize: 10, color: C.txd, lineHeight: 1.6 };

// 발주처별 실측 1순위율·분기 기대 대 실제(m96). 표시 전용 — 조회 실패(winMon=null)면 통째로 숨긴다.
function WinMonitor({ winMon }) {
  const [mineOnly, setMineOnly] = useState(true);
  const rows = useMemo(() => agencyRows(winMon.agencies, { mineOnly }), [winMon, mineOnly]);
  return (
    <>
      <div style={secTitle}>분기별 기대 대 실제 1순위</div>
      <div style={tableBox}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["분기", "개찰 전 업로드 예측", "기대 1순위(건)", "실제 1순위(건)"].map((t, i) => <th key={t} style={th(i === 0 ? { textAlign: "left" } : {})}>{t}</th>)}</tr></thead>
          <tbody>
            {winMon.quarters.map((q) => (
              <tr key={q.q} style={{ borderBottom: "1px solid " + C.bdr }}>
                <td style={td({ textAlign: "left" })}>{quarterLabel(q.q)}</td>
                <td style={td()}>{q.uploads}</td>
                <td style={td()}>{Number(q.expected).toFixed(2)}</td>
                <td style={td({ color: q.actual > 0 ? GREEN : C.txt })}>{q.actual}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={note}>
        기대 = 그 분기에 개찰 전 올렸고 이미 개찰한 예측 전부를 앱 추천 자리 부근에 투찰했다고 볼 때, 발주처별 실측 1순위율을 더한 값(회사 1곳 기준). 실제로 투찰하지 않은 공고가 있거나 당시 추천값이 지금과 달랐으면 기대가 크게 잡힙니다. 두 회사가 모두 투찰하면 기회는 회사마다 따로입니다.
        실제 = 낙찰 기록에서 자사(태찬산업공사·이룸일렉트릭)가 1순위인 공고 수 — 예측을 올리지 않은 공고의 1순위도 포함하고, 결과를 올리지 않은 공고는 세지 못합니다. 그래서 두 열은 같은 공고 묶음이 아닙니다.
      </div>

      <div style={{ ...secTitle, display: "flex", alignItems: "center", gap: 10 }}>
        <span>발주처별 실측 1순위율</span>
        <button onClick={() => setMineOnly((v) => !v)} style={{ padding: "3px 10px", fontSize: 11, background: C.bg3, color: C.gold, border: "1px solid " + C.bdr, borderRadius: 4, cursor: "pointer" }}>
          {mineOnly ? "전체 발주처 보기" : "예측을 올린 발주처만 보기"}
        </button>
      </div>
      <div style={tableBox}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
          <thead><tr>{["발주처", "기관유형", "최근 1년 공고", "최근 1년 내 예측", "참가 중앙값", "1순위율 · 추천 자리", "1순위율 · 분포 한가운데", "연 기대 1순위(건)"].map((t, i) => <th key={t} style={th(i < 2 ? { textAlign: "left" } : {})}>{t}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} style={td({ textAlign: "center", color: C.txd, padding: 20 })}>해당 발주처 없음</td></tr>}
            {rows.map((r) => (
              <tr key={r.key} style={{ borderBottom: "1px solid " + C.bdr }}>
                <td style={td({ textAlign: "left", fontFamily: "inherit" })}>{r.key}</td>
                <td style={td({ textAlign: "left", fontFamily: "inherit", color: C.txm })}>{r.at}</td>
                <td style={td()}>{r.n_12m}</td>
                <td style={td()}>{r.n_my_12m}</td>
                <td style={td()}>{Number(r.pc_med).toLocaleString("en-US")}곳</td>
                <td style={td({ color: C.gold })}>{pct2(r.win_anchor_pct)}</td>
                <td style={td()}>{pct2(r.win_center_pct)}</td>
                <td style={td()}>{r.exp_year.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={note}>
        최근 3년 낙찰 기록 집계(표본 40건 이상 발주처) — 그 자리에 투찰했다면 실제 하한가 이상이면서 1순위 금액보다 낮았을 공고의 비율입니다. 낙찰을 보장하지 않으며, 참가 자격·실적 요건은 반영하지 않습니다.
        추천 자리 = 안착안(하한 통과 95% 기준, 투찰 카드 근거 줄의 참고값)이 대체로 놓이는 구간인 발주처 사정률 평균 +1.0~1.3%p(2026-12-01부터 업로드 예측의 메인 추천은 1위 사정률 평균을 겨냥해 '분포 한가운데' 쪽에 놓임), 분포 한가운데 = 그 발주처 사정률 평균 ±0.25%p. 연 기대 = 최근 1년 공고 수 × 추천 자리 1순위율.
        참가 1,000곳 이상인데 수치가 비정상적으로 높은 발주처는 낙찰 방식이 다를 수 있어 표에서 뺐습니다.{winMon.updated_at ? ` 갱신 ${new Date(winMon.updated_at).toLocaleDateString("sv-SE")}.` : ""}
      </div>
    </>
  );
}

export default function PerformanceTab({ recs, bidDetails, winMon }) {
  const [keywords, setKeywords] = useState(() => loadKeywords());
  const [kwInput, setKwInput] = useState(() => keywords.join(", "));
  const today = new Date().toISOString().slice(0, 10);
  const out = useMemo(() => aggregatePerformance(bidDetails || [], recs || [], keywords, today), [bidDetails, recs, keywords, today]);
  const { months, summary, totals } = out;

  const apply = () => { const kws = saveKeywords(kwInput); setKeywords(kws); setKwInput(kws.join(", ")); };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: C.txt }}>성과 — 자사 성적표</span>
        <span style={{ fontSize: 10, color: C.txd }}>자격 키워드</span>
        <input value={kwInput} onChange={(e) => setKwInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") apply(); }}
          style={{ padding: "4px 8px", fontSize: 11, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 4, width: 180 }} />
        <button onClick={apply} style={{ padding: "4px 10px", fontSize: 11, background: C.bg3, color: C.gold, border: "1px solid " + C.bdr, borderRadius: 4, cursor: "pointer" }}>적용</button>
        <span style={{ fontSize: 10, color: C.txd }}>관내 = 발주처·공고명에 키워드 포함 · 소경쟁 = 참가자 {SMALL_PC_MAX}개사 미만(개찰 후 실측)</span>
      </div>

      {(!bidDetails || bidDetails.length === 0) && (
        <div style={{ padding: 20, color: C.txd, fontSize: 12, background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8, marginBottom: 12 }}>
          SUCVIEW 개찰 결과 업로드가 없습니다. 데이터를 올리면 성적표가 채워집니다.
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 14 }}>
        {SUMMARY_CARDS.map(([label, get, hint, nOf]) => {
          const v = get(summary);
          const color = label === "통과율" && v != null ? (v < PASS_OK ? RED : GREEN) : C.gold;
          return (
            <div key={label} style={{ background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8, padding: "10px 12px" }}>
              <div style={{ fontSize: 10, color: C.txd }}>관내·소경쟁 {label} · 업로드 있는 최근 3개월 ({periodLabel(summary.months)}, {nOf(summary)})</div>
              <div style={{ fontSize: 24, fontWeight: 700, fontFamily: "monospace", color, lineHeight: 1.3 }}>{pct(v)}</div>
              <div style={{ fontSize: 10, color: C.txm, lineHeight: 1.4 }}>{hint}</div>
            </div>
          );
        })}
      </div>

      <div style={{ overflowX: "auto", background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 1100 }}>
          <thead>
            <tr>
              <th style={th({ textAlign: "left" })} rowSpan={2}>월</th>
              <th style={th({ textAlign: "center", color: C.gold })} colSpan={CELL_COLS.length}>관내·소경쟁</th>
              <th style={th({ textAlign: "center", borderLeft: "1px solid " + C.bdr })} colSpan={CELL_COLS.length}>일반</th>
            </tr>
            <tr>
              {["target", "general"].map((g) => CELL_COLS.map(([h], i) => (
                <th key={g + h} style={th(g === "general" && i === 0 ? { borderLeft: "1px solid " + C.bdr } : {})}>{h}</th>
              )))}
            </tr>
          </thead>
          <tbody>
            {months.length === 0 && <tr><td colSpan={1 + CELL_COLS.length * 2} style={td({ textAlign: "center", color: C.txd, padding: 20 })}>데이터 없음</td></tr>}
            {months.map((m) => (
              <tr key={m.month} style={{ borderBottom: "1px solid " + C.bdr }}>
                <td style={td({ textAlign: "left" })}>
                  {m.month}
                  {m.noUpload && <span style={{ marginLeft: 6, fontSize: 9, padding: "1px 5px", border: "1px solid " + C.bdr, borderRadius: 4, color: C.txd }}>업로드 없음</span>}
                </td>
                {["target", "general"].map((g) => CELL_COLS.map(([h, get, colorOf], i) => {
                  const c = m[g];
                  const hide = (m.noUpload && i >= 1) || (g === "general" && h === "커버리지"); // 일반 그룹 커버리지는 정의상 무의미
                  return (
                    <td key={g + h} style={td({ color: hide ? C.txd : colorOf ? colorOf(c) : C.txt, ...(g === "general" && i === 0 ? { borderLeft: "1px solid " + C.bdr } : {}) })}>
                      {hide ? (m.noUpload ? "" : "—") : get(c)}
                    </td>
                  );
                }))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: 8, fontSize: 10, color: C.txd, lineHeight: 1.6 }}>
        <div>전체 투찰 {totals.bids}건 · 하한 미달 {totals.belowFloor}건 · 키워드 일치 {totals.eligibleBids}건(그중 통과 아님 {totals.eligibleNotPassed}건)</div>
        <div>관내·소경쟁 공고 수와 커버리지는 키워드 일치 공고 기준(타지역 소경쟁 공고는 자사 자격 밖). 소경쟁 투찰은 투찰 수·통과율에만 포함. 간격 = 통과 건의 자사 투찰률 − 1위 투찰률 중앙값(%p).</div>
      </div>

      {winMon && <WinMonitor winMon={winMon} />}
    </div>
  );
}
