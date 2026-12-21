import React, { useState, useEffect, useMemo, useTransition } from "react";
import { C } from "../lib/constants.js";
import { buildMatrix, buildCompanyOverlay, matrixLevel, nearWin, groupDist, heatAlpha } from "../lib/participantMatrix.js";
import { sbFetchParticipantDistribution, sbFetchParticipantCompanyTrace } from "../lib/supabase.js";

// 참여업체 사정율 분포 — 공유축 매트릭스 모달. 발주처(canonical_ag) 최근 N건 × 사정율 버킷.
// 셀 = 그 버킷에 베팅한 참여사 수(컬럼별 최대 대비 배경 진하기). 묶음 = 건별 / 년도별 / 전체 합계. ★ = 1순위 버킷. 자리수 토글 0.1/0.05/0.01.
// 경쟁사 검색(등록번호/업체명) → 그 업체가 각 건에서 베팅한 사정율 셀 하이라이트 + 추이.

const RATE_CAVEAT = "업체별사정율(=가정사정율) 100기준 절대값. 추첨 결과 관측 분포 — 의도적 선택 아님.";
const BUCKETS = [
  { v: 0.1,    label: "0.1" },
  { v: 0.05,   label: "0.05" },
  { v: 0.01,   label: "0.01" },
  { v: 0.001,  label: "0.001" },
  { v: 0.0001, label: "0.0001" },
];

// 개찰일 연도 글씨색 (G2BSheetTab odYearColor 축약본) — 최근일수록 빨강, 과거는 흐려짐.
function odColor(od){
  if (!od) return "#666680";
  const y = Number(String(od).slice(0, 4));
  if (!y) return "#cdd2de";
  const off = new Date().getFullYear() - y;
  if (off <= 0) return "#ff6363";
  if (off <= 1) return "#ff9a9a";
  if (off <= 3) return "#ffd02e";
  return "rgba(220,225,235,0.6)";
}

export default function ParticipantMatrixModal({ ag, highlightPnno, onClose }){
  const [bucket, setBucket] = useState(0.05);   // 기본 0.05 — 자동맞춤과 함께 분포 덩어리가 가장 또렷
  const [view, setView] = useState("near");  // "near"=1순위 주변 구간 목록(기본) / "matrix"=숫자 / "dot"=점표분포
  const [nearPnno, setNearPnno] = useState(highlightPnno || "");
  const fetchBucket = view === "near" ? 0.01 : bucket;   // 주변 목록은 저장된 가장 세밀한 단위(0.01). 업체별 4자리 원본(bid_participants)은 용량 정리로 비어 있음
  const [group, setGroup] = useState("bid");   // 묶음: "bid"=건별(최근 30건) / "year"=년도별 합계 / "all"=전체 합계 — 묶음 보기는 이 발주처 자료를 모두 받는다
  const grouped = group !== "bid" && view === "matrix";   // 묶음은 숫자 보기에서만(점표·1순위 주변은 건별)
  const fetchN = grouped ? 1000 : 30;
  const [axisFit, setAxisFit] = useState(true);  // true=밀집 구간만(양 끝 희소 이상치 절단) / false=전체 범위
  const [dist, setDist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isPending, startTransition] = useTransition();   // 토글/버킷 변경 시 무거운 표 렌더를 논블로킹 처리

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");   // 실제 제출된 검색어
  const [trace, setTrace] = useState([]);
  const [searching, setSearching] = useState(false);

  // 사정율 중심 포커스 — 세밀 버킷(0.001/0.0001)에서 자동 선택된 밀집 구간이 아닌 임의 구간을 보기 위함.
  const [center, setCenter] = useState("");    // 중심 사정율(빈값=비활성)
  const [winStr, setWinStr] = useState("0.05");// ± 윈도우(사정율 단위)
  const [focusPnno, setFocusPnno] = useState("");// 건 드롭다운 선택 → 그 건 ★1순위로 중심 설정
  const centerVal = useMemo(() => { const v = parseFloat(center); return isFinite(v) ? v : null; }, [center]);
  const winVal = useMemo(() => { const v = parseFloat(winStr); return isFinite(v) && v > 0 ? v : 0.05; }, [winStr]);
  // ag 변경 시 포커스 초기화(이전 발주처 win_rate가 새 컬럼에 무의미)
  useEffect(() => { setCenter(""); setFocusPnno(""); }, [ag]);

  // 배경 스크롤 잠금
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // 분포 페치 — ag / bucket 변경 시
  useEffect(() => {
    let alive = true;
    setLoading(true); setError(false);
    sbFetchParticipantDistribution(ag, fetchN, fetchBucket).then(d => {
      if (!alive) return;
      if (!d) { setError(true); setDist(null); }
      else setDist(d);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [ag, fetchBucket, fetchN]);

  // 경쟁사 trace 페치 — 검색어 제출 시
  useEffect(() => {
    if (!search){ setTrace([]); return; }
    let alive = true;
    setSearching(true);
    sbFetchParticipantCompanyTrace(ag, search, 30).then(t => {
      if (!alive) return;
      setTrace(Array.isArray(t) ? t : []);
      setSearching(false);
    });
    return () => { alive = false; };
  }, [ag, search]);

  const matrix = useMemo(() => dist ? buildMatrix(grouped ? groupDist(dist, group) : dist) : null, [dist, grouped, group]);
  // 경쟁사 하이라이트는 건별 열에만 의미가 있다 — 묶음 보기에서는 끈다
  const overlay = useMemo(() => grouped ? new Map() : buildCompanyOverlay(trace, bucket), [trace, bucket, grouped]);
  const bidCols = dist && Array.isArray(dist.columns) ? dist.columns : [];

  // 표시 버킷 산출. ① 축 자동맞춤: 양 끝의 희소한 꼬리(각 tailFrac 미만 질량)를 잘라 밀집 구간만 노출
  //   — 단발 이상치(예 1명짜리 110%)가 축을 길게 늘려 본 덩어리가 안 보이는 문제 해소. ★1순위 버킷은 항상 보존.
  // ② 세밀 버킷(특히 0.0001) 과다 시 밀집 상위 MAX_ROWS개만(전 컬럼 합 기준) → 프리즈 방지. 참여합 행은 전체 기준.
  const MAX_ROWS = 600;
  const renderBuckets = useMemo(() => {
    if (!matrix) return [];
    let buckets = matrix.buckets;   // 사정율 내림차순
    if (centerVal != null) {
      // 사정율 중심 포커스 — 입력값 ± 윈도우 구간만 표시(자동맞춤 절단 대체).
      const w = winVal > 0 ? winVal : 0.05;
      buckets = buckets.filter(b => b >= centerVal - w && b <= centerVal + w);
    } else if (axisFit && buckets.length > 5) {
      // 밀도 기반 절단: 양 끝에서 "희소한"(피크 대비 미달) 행을 연속으로 잘라낸다.
      // 하한처럼 빽빽한 끝은 임계 미달이 아니라 바로 멈춰 보존됨 → 비대칭 분포(긴 윗꼬리)에 적합.
      // 과도 절단 방지: 각 끝에서 최대 MASS_CAP 질량까지만 잘라낸다.
      const totals = buckets.map(b => matrix.bucketTotalOf(b));
      const grand = totals.reduce((s, c) => s + c, 0);
      const peak = totals.reduce((m, c) => c > m ? c : m, 0);
      if (grand > 0 && peak > 0) {
        const thr = Math.max(2, peak * 0.05);   // 피크의 5% 미만 = 희소 꼬리
        const massCap = grand * 0.20;
        let hi = 0, accH = 0;
        while (hi < buckets.length - 1 && totals[hi] < thr && accH + totals[hi] <= massCap) { accH += totals[hi]; hi++; }
        let lo = buckets.length - 1, accL = 0;
        while (lo > hi && totals[lo] < thr && accL + totals[lo] <= massCap) { accL += totals[lo]; lo--; }
        // ★1순위 버킷이 잘려나가지 않도록 범위 확장
        let hiVal = buckets[hi], loVal = buckets[lo];
        for (const k of matrix.winKeys) {
          const w = Number(k);
          if (!isFinite(w)) continue;
          if (w > hiVal) hiVal = w;
          if (w < loVal) loVal = w;
        }
        buckets = buckets.filter(b => b <= hiVal && b >= loVal);
      }
    }
    if (buckets.length > MAX_ROWS) {
      // ★1순위 버킷은 밀도와 무관하게 무조건 보존(각 입찰 1등 행이 잘려 사라지던 문제 해소).
      // 나머지는 밀집 상위로 채워 MAX_ROWS 맞춤.
      const winKeys = new Set(matrix.winKeys);
      const wins = buckets.filter(b => winKeys.has(matrix.bkey(b)));
      const rest = buckets.filter(b => !winKeys.has(matrix.bkey(b)))
        .sort((a, b) => matrix.bucketTotalOf(b) - matrix.bucketTotalOf(a))
        .slice(0, Math.max(0, MAX_ROWS - wins.length));
      return [...wins, ...rest].sort((a, b) => b - a);
    }
    return buckets;
  }, [matrix, axisFit, centerVal, winVal]);
  const hiddenRows = matrix ? matrix.buckets.length - renderBuckets.length : 0;
  const truncated = hiddenRows > 0;
  const denseCapped = matrix ? renderBuckets.length >= MAX_ROWS && matrix.buckets.length > MAX_ROWS : false;

  // 열별 "보이는 합" — 실제 렌더되는 버킷(renderBuckets) 안의 셀 cnt만 합산. 참여합(전체)과의 격차로 숨김량 노출.
  const visibleTotals = useMemo(() => {
    const m = new Map();
    if (!matrix) return m;
    for (const c of matrix.columns) {
      let s = 0;
      for (const b of renderBuckets) { const cell = matrix.cell(c.pn_no, b); if (cell) s += cell.cnt; }
      m.set(c.pn_no, s);
    }
    return m;
  }, [matrix, renderBuckets]);

  const fmtBucket = (b) => Number(b).toFixed(matrix ? matrix.decimals : 2);
  const colCount = matrix ? matrix.columns.length : 0;

  const headerBtn = { padding: "4px 10px", fontSize: 12, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5, cursor: "pointer" };

  // 셀 스타일 — 히트맵: 그 열의 최대값 대비 배경을 진하게(빨강 한 가지 색). 글씨는 한 가지 밝은 색.
  // 1순위(★)·검색업체 하이라이트 합성
  const cellStyle = (cnt, colMax, isWin, isCompany) => {
    const a = heatAlpha(cnt, colMax);
    const s = { fontSize: 13, fontWeight: a >= 0.5 ? 700 : 500, color: isWin ? "#8a6d00" : a >= 0.35 ? "#f6f7fb" : C.txm, background: isWin ? "#ffffff" : a ? `rgba(255,99,71,${a})` : undefined, padding: "2px 4px", textAlign: "center", whiteSpace: "nowrap", borderLeft: "1px solid " + C.bdr };
    if (isCompany){ s.outline = "2px solid #5dca96"; s.outlineOffset = "-2px"; }
    return s;
  };

  // 점표 뷰 — 강조 단계(0 최강 … 7 약)별 점 지름. 셀 숫자 대신 크기로 참여수 표현.
  // 최소 점 크기 7px 보장 — 1~2명 버킷도 또렷이 보이도록(예전 4~5px는 거의 안 보임).
  const DOT_SIZE = [13, 12, 11, 10, 9, 8, 7];
  const DOT_MIN = 7;
  // 점 색 — 버킷에 업체가 몰릴수록(강도 0 최강) 빨강 → 노랑 → 파랑 → 회색. 크기에 더해 색으로도 밀집도 강조.
  const DOT_COLOR = ["#ff4d4f", "#ff4d4f", "#ffce3a", "#ffce3a", "#4d9fff", "#4d9fff", "#9aa3b4", "#8a93a6"];
  const dotColorOf = (lvl) => (DOT_COLOR[lvl] != null ? DOT_COLOR[lvl] : "#8a93a6");
  const dotEl = (cnt, lvl, isWin, isCompany) => {
    const size = cnt > 0 ? (DOT_SIZE[lvl] != null ? DOT_SIZE[lvl] : DOT_MIN) : 0;
    // 검색사인데 그 버킷 참여 0 → 빈 초록 링만
    if (size === 0) return isCompany
      ? <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", border: "2px solid #5dca96", boxSizing: "border-box" }} />
      : null;
    // 1순위(★)는 밀집도와 의미가 달라 금색 유지, 그 외는 밀집도 색(빨강>노랑>파랑>회색).
    return <span style={{ display: "inline-block", width: size, height: size, borderRadius: "50%", background: isWin ? C.gold : dotColorOf(lvl), outline: isCompany ? "2px solid #5dca96" : "none", outlineOffset: 1 }} />;
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 10, padding: 16, maxWidth: 1500, width: "98%", maxHeight: "92vh", overflow: "hidden", display: "flex", flexDirection: "column" }}>

        {/* 헤더 */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, color: C.gold, fontSize: 14 }}>
            참여업체 사정율 분포 — <span style={{ color: C.txt }}>{ag}</span>
            {matrix && !loading && <span style={{ color: C.txm, fontWeight: 400, fontSize: 12, marginLeft: 8 }}>{grouped ? `${bidCols.length}건 ${group === "year" ? "년도별" : "전체"} 합계` : `최근 ${colCount}건`}{view === "near" ? "" : ` · 버킷 ${bucket}`}</span>}
          </span>
          <button onClick={onClose} style={headerBtn}>닫기 ✕</button>
        </div>

        {/* 컨트롤바 */}
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8, flexWrap: "wrap", fontSize: 12 }}>
          {view !== "near" && <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: C.txm }}>
            버킷 자리수
            <span style={{ display: "inline-flex", border: "1px solid " + C.bdr, borderRadius: 6, overflow: "hidden" }}>
              {BUCKETS.map(b => (
                <button key={b.v} onClick={() => startTransition(() => setBucket(b.v))} title={`사정율 ${b.label} 단위로 묶기`}
                  style={{ padding: "3px 10px", fontSize: 11, border: "none", cursor: "pointer", background: bucket === b.v ? C.gold : C.bg3, color: bucket === b.v ? C.bg : C.txm, fontWeight: bucket === b.v ? 700 : 400 }}>
                  {b.label}
                </button>
              ))}
            </span>
          </span>}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: C.txm }}>
            보기
            <span style={{ display: "inline-flex", border: "1px solid " + C.bdr, borderRadius: 6, overflow: "hidden" }}>
              {[{ v: "near", label: "1순위 주변", tip: "한 건에서 1순위 구간 위·아래로 업체가 몇 곳씩 있었는지 숫자로" }, { v: "matrix", label: "숫자", tip: "버킷별 참여사 수 숫자" }, { v: "dot", label: "점표", tip: "점 크기로 분포 — 모든 건 한눈에" }].map(o => (
                <button key={o.v} onClick={() => startTransition(() => setView(o.v))} title={o.tip}
                  style={{ padding: "3px 10px", fontSize: 11, border: "none", cursor: "pointer", background: view === o.v ? C.gold : C.bg3, color: view === o.v ? C.bg : C.txm, fontWeight: view === o.v ? 700 : 400 }}>
                  {o.label}
                </button>
              ))}
            </span>
          </span>
          {view !== "near" && <>
          {view === "matrix" && <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: C.txm }}>
            묶음
            <span style={{ display: "inline-flex", border: "1px solid " + C.bdr, borderRadius: 6, overflow: "hidden" }}>
              {[{ v: "bid", label: "건별", tip: "최근 30건을 한 건씩" }, { v: "year", label: "년도별", tip: "이 발주처 자료 전부를 개찰 연도마다 더해서" }, { v: "all", label: "전체", tip: "이 발주처 자료 전부를 한 열로 더해서" }].map(o => (
                <button key={o.v} onClick={() => startTransition(() => setGroup(o.v))} title={o.tip}
                  style={{ padding: "3px 10px", fontSize: 11, border: "none", cursor: "pointer", background: group === o.v ? C.gold : C.bg3, color: group === o.v ? C.bg : C.txm, fontWeight: group === o.v ? 700 : 400 }}>
                  {o.label}
                </button>
              ))}
            </span>
          </span>}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: C.txm }}>
            축
            <span style={{ display: "inline-flex", border: "1px solid " + C.bdr, borderRadius: 6, overflow: "hidden" }}>
              {[{ v: true, label: "자동맞춤" }, { v: false, label: "전체" }].map(o => (
                <button key={String(o.v)} onClick={() => startTransition(() => setAxisFit(o.v))} title={o.v ? "양 끝 희소 이상치 잘라 밀집 구간만 — 덩어리가 또렷이 보임" : "전체 사정율 범위(이상치 포함)"}
                  style={{ padding: "3px 10px", fontSize: 11, border: "none", cursor: "pointer", background: axisFit === o.v ? C.gold : C.bg3, color: axisFit === o.v ? C.bg : C.txm, fontWeight: axisFit === o.v ? 700 : 400 }}>
                  {o.label}
                </button>
              ))}
            </span>
          </span>
          {/* 사정율 중심 포커스 — 건 선택 또는 값 입력으로 임의 구간을 세밀 버킷에서 직접 보기 */}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: C.txm }}>
            건
            <select value={focusPnno} title="입찰(개찰일) 선택 → 그 건 ★1순위 사정율로 중심 설정"
              onChange={e => {
                const pn = e.target.value;
                setFocusPnno(pn);
                if (pn && matrix) {
                  const col = bidCols.find(c => c.pn_no === pn);
                  if (col && col.win_rate != null) setCenter(Number(col.win_rate).toFixed(matrix.decimals));
                }
              }}
              style={{ padding: "3px 6px", fontSize: 11, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5, maxWidth: 150 }}>
              <option value="">선택…</option>
              {matrix && bidCols.map(c => (
                <option key={c.pn_no} value={c.pn_no}>
                  {(c.od ? String(c.od).slice(5) : "—")} ★{c.win_rate != null ? Number(c.win_rate).toFixed(2) : "—"}
                </option>
              ))}
            </select>
            중심
            <input value={center} onChange={e => { setCenter(e.target.value); setFocusPnno(""); }} placeholder="사정율" inputMode="decimal"
              title="이 사정율 주변만 표시 — 자동 선택 밀집 구간이 아닌 임의 구간 탐색"
              style={{ padding: "3px 6px", fontSize: 11, width: 64, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5 }} />
            ±
            <input value={winStr} onChange={e => setWinStr(e.target.value)} inputMode="decimal" title="중심 ± 윈도우(사정율 단위)"
              style={{ padding: "3px 6px", fontSize: 11, width: 48, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5 }} />
            {centerVal != null && <button type="button" onClick={() => { setCenter(""); setFocusPnno(""); }} style={{ ...headerBtn, padding: "3px 8px", color: C.txd }}>해제</button>}
          </span>
          {isPending && <span style={{ color: C.txd, fontSize: 11 }}>그리는 중…</span>}
          {!grouped && <form onSubmit={e => { e.preventDefault(); setSearch(query.trim()); }} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="경쟁사 검색 (등록번호/업체명)"
              style={{ padding: "4px 8px", fontSize: 12, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5, minWidth: 220 }} />
            <button type="submit" style={headerBtn}>검색</button>
            {search && <button type="button" onClick={() => { setQuery(""); setSearch(""); }} style={{ ...headerBtn, color: C.txd }}>해제</button>}
          </form>}
          {search && !grouped && <span style={{ color: searching ? C.txd : "#5dca96", fontSize: 11 }}>
            {searching ? "검색 중…" : `"${search}" ${overlay.size}건 매칭`}
          </span>}
          </>}
        </div>

        {/* 축 자동맞춤 / 세밀 버킷 절단 안내 */}
        {!loading && !error && truncated && view !== "near" && (
          <div style={{ fontSize: 11, color: "#e0b84a", background: "rgba(255,209,46,0.10)", border: "1px solid " + C.bdr, borderRadius: 5, padding: "5px 8px", marginBottom: 6 }}>
            {centerVal != null
              ? `사정율 중심 ${centerVal} ±${winVal} 구간만 표시(${hiddenRows.toLocaleString()}행 숨김). ★1순위는 항상 보존. 해제하면 전체. `
              : (axisFit && `축 자동맞춤: 양 끝 희소 이상치 ${hiddenRows.toLocaleString()}행 숨김(밀집 구간만, 참여합은 전체 기준). 전체 범위는 축 [전체]. `)}
            {denseCapped && `${bucket} 단위는 과도하게 세밀합니다 — 밀집 상위 ${MAX_ROWS}행만 표시(★1순위 제외). 더 큰 단위 권장.`}
          </div>
        )}

        {/* 본문 */}
        <div style={{ flex: 1, overflow: "auto", overscrollBehavior: "contain", border: "1px solid " + C.bdr, borderRadius: 6 }}>
          {loading && <div style={{ padding: 40, textAlign: "center", color: C.txd, fontSize: 13 }}>분포 불러오는 중…</div>}
          {error && <div style={{ padding: 40, textAlign: "center", color: "#e07a7a", fontSize: 13 }}>분포를 불러오지 못했습니다.</div>}
          {!loading && !error && matrix && colCount === 0 && (
            <div style={{ padding: 40, textAlign: "center", color: C.txd, fontSize: 13 }}>이 발주처의 참여업체 데이터가 없습니다.</div>
          )}
          {!loading && !error && matrix && colCount > 0 && view === "near" && Number(dist.bucket) === 0.01 && (() => {
            const normPn = (p) => String(p || "").replace(/-\d{2,3}$/, "");   // 차수 접미사 유무 차이 흡수(G2BSheetTab과 동일)
            const col = matrix.columns.find(c => c.pn_no === nearPnno) || matrix.columns.find(c => normPn(c.pn_no) === normPn(nearPnno)) || matrix.columns[0];
            const nw = nearWin(dist, col.pn_no, 10);
            const td = { padding: "5px 18px", borderTop: "1px solid " + C.bdr, whiteSpace: "nowrap" };
            return (
              <div style={{ padding: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 12, color: C.txm, flexWrap: "wrap" }}>
                  건
                  <select value={col.pn_no} onChange={e => setNearPnno(e.target.value)}
                    style={{ padding: "4px 8px", fontSize: 12, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5, maxWidth: 520 }}>
                    {matrix.columns.map(c => (
                      <option key={c.pn_no} value={c.pn_no}>{c.od || "—"} · ★{c.win_rate != null ? Number(c.win_rate).toFixed(4) : "—"} · {c.pn || c.pn_no}</option>
                    ))}
                  </select>
                  <span>참여 {nw.total.toLocaleString()}개사 · 1순위 {col.win_rate != null ? Number(col.win_rate).toFixed(4) : "—"} · 1순위 구간 위·아래 10칸 (높은 사정율이 위, 한 칸 = 0.01)</span>
                </div>
                <table style={{ borderCollapse: "collapse", fontSize: 15, margin: "0 auto", fontVariantNumeric: "tabular-nums" }}>
                  <thead>
                    <tr style={{ color: C.txd, fontSize: 11 }}>
                      <th style={{ ...td, borderTop: "none", textAlign: "left" }}>위치</th>
                      <th style={{ ...td, borderTop: "none", textAlign: "right" }}>업체 사정율 구간</th>
                      <th style={{ ...td, borderTop: "none", textAlign: "right" }}>업체 수</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nw.rows.map((x, i) => {
                      const off = nw.winIndex - i;   // 양수=1순위 구간보다 위
                      return (
                        <tr key={x.rate} style={{ background: x.win ? "#ffffff" : undefined }}>
                          <td style={{ ...td, color: x.win ? "#8a6d00" : C.txd, fontSize: 12, fontWeight: x.win ? 800 : 400 }}>{x.win ? "★ 1순위 구간" : nw.winIndex < 0 ? "" : off > 0 ? `위 ${off}` : `아래 ${-off}`}</td>
                          <td style={{ ...td, textAlign: "right", color: x.win ? "#8a6d00" : C.txt, fontWeight: x.win ? 800 : 500 }}>{x.rate.toFixed(2)}대</td>
                          <td style={{ ...td, textAlign: "right", color: x.win ? "#8a6d00" : C.txm, fontWeight: x.win ? 800 : 400 }}>{x.cnt}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {nw.winIndex < 0 && <div style={{ textAlign: "center", color: C.txd, fontSize: 11, marginTop: 8 }}>이 건은 1순위 구간 표시가 없어 높은 사정율부터 보여 줍니다.</div>}
              </div>
            );
          })()}
          {!loading && !error && matrix && colCount > 0 && view !== "near" && (
            <table style={{ borderCollapse: "collapse", fontSize: 11, tableLayout: "fixed", width: grouped ? 52 + 72 * colCount : "100%" }}>
              <colgroup>
                <col style={{ width: 52 }} />
                {matrix.columns.map(c => <col key={c.pn_no} style={{ width: grouped ? 72 : view === "dot" ? 22 : 40 }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th style={{ position: "sticky", left: 0, top: 0, zIndex: 3, background: C.bg3, color: C.txd, padding: "4px 6px", textAlign: "right", borderBottom: "1px solid " + C.bdr, fontWeight: 600 }}>사정율 \ 건</th>
                  {matrix.columns.map(c => {
                    const isHi = c.pn_no === highlightPnno;
                    if (grouped) return (
                      <th key={c.pn_no} title={`${c.pn_no} · ${c.bids}건 · 참여 ${c.n}곳`}
                        style={{ position: "sticky", top: 0, zIndex: 2, background: C.bg3, padding: "3px 2px", textAlign: "center", borderBottom: "1px solid " + C.bdr, borderLeft: "1px solid " + C.bdr, verticalAlign: "bottom" }}>
                        <div style={{ color: group === "year" ? odColor(c.pn_no) : C.gold, fontWeight: 700, fontSize: 12 }}>{c.pn_no}</div>
                        <div style={{ color: C.txm, fontSize: 9 }}>{c.bids}건</div>
                      </th>
                    );
                    return (
                      <th key={c.pn_no} title={`${c.pn || ""}\n개찰일 ${c.od || "—"} · 참여 ${c.n}건 · 1순위 ${c.win_rate != null ? Number(c.win_rate).toFixed(4) : "—"}`}
                        style={{ position: "sticky", top: 0, zIndex: 2, background: isHi ? "#433b30" : C.bg3, padding: "3px 2px", textAlign: "center", borderBottom: "1px solid " + C.bdr, borderLeft: "1px solid " + C.bdr, verticalAlign: "bottom" }}>
                        <div style={{ color: odColor(c.od), fontWeight: 700, fontSize: 10 }}>{c.od ? String(c.od).slice(5) : "—"}</div>
                        {view !== "dot" && <div style={{ color: isHi ? C.gold : C.txm, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 9 }}>{c.pn || c.pn_no}</div>}
                        <div style={{ color: "#ffd02e", fontSize: 9 }}>★{c.win_rate != null ? Number(c.win_rate).toFixed(2) : "—"}</div>
                      </th>
                    );
                  })}
                </tr>
                {/* 검색업체 추이 행 */}
                {search && !grouped && (
                  <tr>
                    <th style={{ position: "sticky", left: 0, zIndex: 2, background: C.bg2, color: "#5dca96", padding: "2px 6px", textAlign: "right", fontWeight: 700, fontSize: 9, borderBottom: "1px solid " + C.bdr }}>검색사 사정율</th>
                    {matrix.columns.map(c => {
                      const ov = overlay.get(c.pn_no);
                      return <td key={c.pn_no} style={{ background: C.bg2, color: ov ? "#5dca96" : C.txd, textAlign: "center", fontSize: 9, padding: "2px", borderLeft: "1px solid " + C.bdr, borderBottom: "1px solid " + C.bdr }}>{ov ? ov.adj_rate.toFixed(2) : "·"}</td>;
                    })}
                  </tr>
                )}
              </thead>
              <tbody>
                {renderBuckets.map(b => {
                  const bk = matrix.bkey(b);
                  return (
                    <tr key={bk}>
                      <td style={{ position: "sticky", left: 0, zIndex: 1, background: C.bg2, color: C.txm, padding: "2px 6px", textAlign: "right", fontWeight: 600, borderTop: "1px solid " + C.bdr }}>{fmtBucket(b)}</td>
                      {matrix.columns.map(c => {
                        const cell = matrix.cell(c.pn_no, b);
                        const ov = overlay.get(c.pn_no);
                        const isCompany = !!(ov && ov.bucketKey === bk);
                        if (!cell && !isCompany) {
                          return <td key={c.pn_no} style={{ borderLeft: "1px solid " + C.bdr, borderTop: "1px solid " + C.bdr }} />;
                        }
                        const cnt = cell ? cell.cnt : 0;
                        const lvl = matrixLevel(cnt, matrix.colMax(c.pn_no));
                        const isWin = matrix.isWinCell(c.pn_no, b);
                        const wins = cell ? cell.wins : 0;
                        const title = grouped
                          ? `${c.pn_no} · 사정율 ${fmtBucket(b)} · 참여 ${cnt}곳${wins ? ` · 1순위 ${wins}건` : ""}`
                          : `${c.od || ""} · 사정율 ${fmtBucket(b)} · ${cnt}개사${isWin ? " · ★1순위" : ""}${isCompany ? " · 검색사" : ""}`;
                        if (view === "dot") {
                          return (
                            <td key={c.pn_no} title={title}
                              style={{ padding: "1px 0", textAlign: "center", lineHeight: 0, borderLeft: "1px solid " + C.bdr, borderTop: "1px solid " + C.bdr, background: isWin ? "#ffffff" : undefined }}>
                              {dotEl(cnt, lvl, isWin, isCompany)}
                            </td>
                          );
                        }
                        return (
                          <td key={c.pn_no} title={title}
                            style={{ ...cellStyle(cnt, matrix.colMax(c.pn_no), isWin, isCompany), borderTop: "1px solid " + C.bdr }}>
                            {wins > 0 && <span style={{ color: "#ffd02e", fontSize: 10, marginRight: 2 }}>★{wins}</span>}
                            {isWin ? "★" : ""}{cnt || (isCompany ? "·" : "")}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {/* 참여합 행 — 숨김(축 자동맞춤/세밀 버킷 절단) 있을 땐 "보이는 합 / 참여합" 2줄 */}
                <tr>
                  <td style={{ position: "sticky", left: 0, zIndex: 1, background: C.bg3, color: C.txd, padding: "3px 6px", textAlign: "right", fontWeight: 700, borderTop: "2px solid " + C.bdr }}>
                    {truncated ? (
                      <div style={{ lineHeight: 1.15 }}>
                        <div style={{ fontSize: 9, fontWeight: 400, color: C.txd }}>보이는</div>
                        <div>참여합</div>
                      </div>
                    ) : "참여합"}
                  </td>
                  {matrix.columns.map(c => {
                    const tot = matrix.colTotal(c.pn_no);
                    const vis = visibleTotals.get(c.pn_no);
                    const showFrac = truncated && vis != null && vis < tot;
                    return (
                      <td key={c.pn_no} title={showFrac ? `보이는 합 ${vis} / 참여합 ${tot} (숨김 ${tot - vis})` : `참여합 ${tot}`}
                        style={{ background: C.bg3, color: C.txm, textAlign: "center", fontWeight: 600, padding: "3px 2px", borderLeft: "1px solid " + C.bdr, borderTop: "2px solid " + C.bdr }}>
                        {showFrac ? (
                          <div style={{ lineHeight: 1.15 }}>
                            <div style={{ fontSize: 9, fontWeight: 400, color: C.txd }}>{vis}</div>
                            <div>{tot}</div>
                          </div>
                        ) : tot}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          )}
        </div>

        {view === "matrix" && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: 10, color: C.txd, flexWrap: "wrap" }}>
            <span style={{ color: C.txm }}>참여 수(열마다 가장 많은 칸 기준)</span>
            적음
            {[0.1, 0.3, 0.5, 0.7, 1].map(r => <span key={r} style={{ display: "inline-block", width: 16, height: 10, background: `rgba(255,99,71,${heatAlpha(r * 10, 10)})`, border: "1px solid " + C.bdr }} />)}
            많음
            {grouped && <span style={{ marginLeft: 8 }}><span style={{ color: "#ffd02e" }}>★n</span> = 그 구간이 1순위 구간이었던 건수(지난 결과일 뿐, 1등이 잘 나오는 구간이라는 뜻은 아님)</span>}
          </div>
        )}
        {view === "dot" && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8, fontSize: 10, color: C.txd, flexWrap: "wrap" }}>
            <span style={{ color: C.txm }}>밀집도</span>
            {[{ c: "#ff4d4f", l: "높음" }, { c: "#ffce3a", l: "중상" }, { c: "#4d9fff", l: "중하" }, { c: "#8a93a6", l: "낮음" }].map(s => (
              <span key={s.l} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: s.c }} />
                {s.l}
              </span>
            ))}
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: C.gold }} />
              ★1순위
            </span>
          </div>
        )}
        <div style={{ fontSize: 10, color: C.txd, marginTop: 8, lineHeight: 1.5 }}>
          {RATE_CAVEAT} {view !== "near" && <span style={{ color: C.txm }}>세로=사정율 버킷(높을수록 위), 셀=그 버킷 참여사 수({view === "dot" ? "몰릴수록 점이 크고 빨강 → 노랑 → 파랑 → 회색" : "몰릴수록 배경이 진함"}), ★=1순위 버킷. 80~120 범위만 표시.</span>}
        </div>
      </div>
    </div>
  );
}
