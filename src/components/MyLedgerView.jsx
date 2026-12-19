// 자사 투찰 대장 — 인포21C 나의투찰성향을 모은 표 + 쓰던 "년도별_나라장터자료" 엑셀에 이어 쓰기.
// 표시·내려받기 전용(스펙 .scratch/my-bid-ledger/spec.md §6.2, §6.4). 상태(rows)는 App이 들고 있다.
import React, { useState, useMemo, useRef } from "react";
import * as XLSX from "xlsx";
import { C } from "../lib/constants.js";
import { COMPANY, parseLedgerRows, filterLedger, firstNum, firstPlaceRate } from "../lib/myLedger.js";
import { appendLedgerRows, appendMilitaryRows } from "../lib/ledgerXlsx.js";
import { sbSaveLedger } from "../lib/supabase.js";

const STEP = 200;
const fmtNum = v => (v == null ? "—" : Number(v).toLocaleString("ko-KR"));
const fmtRate = v => (v == null ? "—" : v.toFixed(4));
const pad = n => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${pad(d.getFullYear() % 100)}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
const tick = () => new Promise(r => setTimeout(r, 30)); // 무거운 계산 전에 "읽는 중" 문구가 먼저 그려지게

// w = 고정 폭(px). flex = 남는 폭을 나눠 갖는 비율(%) — 긴 글자 칸만 줄었다 늘었다 해서 13열이 한 화면에 들어온다
const COLS = [
  { label: "번호", w: 52, num: true, get: r => r.seq_no ?? "—" },
  { label: "입찰번호", w: 136, get: r => r.pn_no },
  { label: "공고명", flex: 46, get: r => r.pn ?? "—" },
  { label: "발주처", flex: 31, get: r => r.ag ?? "—" },
  { label: "업종", w: 42, get: r => r.cat ?? "—" },
  { label: "개찰일", w: 96, get: r => r.od ?? "—" },
  { label: "예비기초금액", w: 100, num: true, get: r => fmtNum(r.ba) },
  { label: "A값", w: 84, num: true, get: r => fmtNum(r.av) },
  { label: "예정가격", w: 100, num: true, get: r => fmtNum(r.xp) },
  { label: "1등 투찰률", w: 74, num: true, get: r => fmtRate(firstPlaceRate(r)) },
  { label: "발주처사정율", w: 84, num: true, get: r => fmtRate(firstNum(r.ar1_text)) },
  { label: "자사순위", w: 116, num: true, get: r => r.own_rank },
  { label: "1순위업체", flex: 23, get: r => r.co ?? "—" },
];
const colW = c => (c.flex ? { width: c.flex + "%", maxWidth: 0 } : { width: c.w, minWidth: c.w }); // maxWidth 0 = 내용 길이가 폭을 밀어내지 않게
const btn = { padding: "5px 12px", fontSize: 12, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 6, cursor: "pointer" };
const ctl = { padding: "4px 8px", fontSize: 12, background: C.bg3, color: C.txt, border: "1px solid " + C.bdr, borderRadius: 5 };
const cell = { padding: "4px 6px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", borderBottom: "1px solid " + C.bdr };

function rankCell(v) {
  if (v == null) return "—";
  if (v < 0) return <span style={{ color: C.txd }}>하한 미달({v})</span>;
  return <span style={{ fontWeight: v === 1 ? 700 : 400, color: v === 1 ? C.gold : C.txt }}>{v.toLocaleString("ko-KR")}</span>;
}

// 엑셀이 파일을 잠가 두면 브라우저가 영어 오류를 낸다 — 무엇을 하면 되는지로 바꿔 알린다
const readBytes = async file => {
  try { return new Uint8Array(await file.arrayBuffer()); }
  catch { throw new Error("파일을 읽지 못했습니다 — 엑셀에서 열려 있으면 닫고 다시 고르세요"); }
};

const some = (list, n = 5) => list.slice(0, n).join(", ") + (list.length > n ? " 외" : "");
// 년도별 시트 한 장의 이어 쓰기 결과 문구
const yearLine = y => y.skipped ? `건너뜀 — ${y.skipped}` : [
  y.newYears.length && `${y.newYears.join("·")}년 열을 새로 만듦`, y.added && `값 ${y.added}개 넣음`, y.removed && `기초자료에 없는 값 ${y.removed}개 뺌`, y.changed && `바뀐 칸 ${y.changed}개`,
].filter(Boolean).join(", ") || "바뀐 것 없음";
const yearWarnings = y => [
  y.undated.length && `개찰일로 연도를 알 수 없어 넣지 않음 ${y.undated.length}건: ${some(y.undated)}`,
  y.outside.length && `시트의 구간 밖이라 넣지 않음 ${y.outside.length}건: ${some(y.outside)}`,
  y.blocked.length && `손으로 쓴 글자가 있어 넣지 않은 칸 ${y.blocked.length}개: ${some(y.blocked)}`,
].filter(Boolean);

export default function MyLedgerView({ rows, error, onReload }) {
  const [g2bOnly, setG2bOnly] = useState(true);
  const [year, setYear] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("od_desc");
  const [show, setShow] = useState(STEP);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null);   // { type: "ok" | "err", text }
  const [result, setResult] = useState(null); // 이어 쓰기 결과 { report, bytes, name }
  const seedRef = useRef(null), appendRef = useRef(null), milRef = useRef(null);

  const years = useMemo(() => [...new Set((rows || []).map(r => (r.od_date || "").slice(0, 4)).filter(Boolean))].sort().reverse(), [rows]);
  const shown = useMemo(() => filterLedger(rows || [], { g2bOnly, year, q, sort }), [rows, g2bOnly, year, q, sort]);
  const latest = useMemo(() => (rows || []).reduce((m, r) => (r.od_date && r.od_date > m ? r.od_date : m), ""), [rows]);
  const reset = fn => v => { fn(v); setShow(STEP); };

  // 처음 한 번: 쓰던 파일의 "기초자료" 시트를 대장에 채운다
  const onSeed = async file => {
    setNote(null); setResult(null); setBusy("기준 파일을 읽는 중… (10초쯤 걸립니다)");
    try {
      await tick();
      const wb = XLSX.read(await readBytes(file), { type: "array", raw: true, sheets: ["기초자료"] });
      const ws = wb.Sheets["기초자료"];
      if (!ws) throw new Error("'기초자료' 시트를 찾지 못했습니다 — 년도별_나라장터자료 파일이 맞는지 확인해 주세요");
      const parsed = parseLedgerRows(XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true }), "seed");
      if (!parsed.length) throw new Error("기초자료 시트에서 읽은 행이 없습니다");
      if (!window.confirm(`${parsed.length.toLocaleString()}행을 대장에 채웁니다. 계속할까요?`)) return;
      setBusy("대장에 저장하는 중…");
      const r = await sbSaveLedger(parsed);
      setNote({ type: "ok", text: `기준 파일 반영: 새 ${r.added.toLocaleString()}건 · 갱신 ${r.updated.toLocaleString()}건` + (r.skippedSeed ? ` · 나의투찰성향으로 이미 들어온 ${r.skippedSeed}건은 그대로 둠` : "") + (r.dupes ? ` · 파일 안 중복 ${r.dupes}건` : "") });
      onReload();
    } catch (e) { setNote({ type: "err", text: e.message }); }
    finally { setBusy(""); }
  };

  // 쓰던 파일을 골라 새 행을 이어 쓰고, 앱으로 들어온 번호대의 발주처사정율 글자 크기·빨강도 맞춘 사본을 만든다(원본은 그대로).
  // military = 군부대 엑셀: 국방전자조달 공고를 2행부터 최신순으로 끼운다
  const onAppend = async (file, military) => {
    setNote(null); setResult(null); setBusy("엑셀에 이어 쓰는 중… (10초쯤 걸립니다)");
    try {
      await tick();
      const src = await readBytes(file);
      const { bytes, report } = await (military ? appendMilitaryRows : appendLedgerRows)(src, rows);
      setResult({ report, military, bytes: bytes === src ? null : bytes, name: `${military ? "군부대엑셀" : "년도별_나라장터자료"}_${stamp()}.xlsx` });
    } catch (e) { setNote({ type: "err", text: e.message }); }
    finally { setBusy(""); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([result.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a"); a.href = url; a.download = result.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  if (error) return <div style={{ padding: 16, color: "#ef6f6f", fontSize: 13 }}>{error} <button onClick={onReload} style={{ ...btn, marginLeft: 8 }}>다시 읽기</button></div>;
  if (rows === null) return <div style={{ padding: 24, color: C.txm, fontSize: 13 }}>대장을 읽는 중…</div>;

  const rep = result?.report;
  const yearResult = rep?.years.map(y => (
    <div key={y.name} style={{ color: C.txm }}>
      {y.name}: {yearLine(y)}
      {yearWarnings(y).map(w => <div key={w} style={{ color: "#ef6f6f" }}>{w}</div>)}
    </div>
  ));
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={{ fontWeight: 700, color: C.txt, fontSize: 13 }}>{COMPANY}</span>
        <span style={{ color: C.txm, fontSize: 12 }}>{rows.length ? `마지막 반영: 개찰일 ${latest.slice(2) || "—"}까지 · ${rows.length.toLocaleString()}건` : "대장이 비어 있습니다"}</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6 }}>
          <button disabled={!!busy} onClick={() => seedRef.current.click()} style={btn} title="쓰던 년도별_나라장터자료 파일의 '기초자료' 시트를 대장에 채웁니다. 처음 한 번만 하면 됩니다.">기준 파일에서 채우기</button>
          <button disabled={!!busy || !rows.length} onClick={() => appendRef.current.click()} style={{ ...btn, background: C.gold, color: C.bg, fontWeight: 600, border: "none" }} title="쓰던 년도별_나라장터자료 파일을 고르면, 대장에만 있는 새 행을 맨 아래에 이어 쓴 새 파일을 만듭니다. 1등투찰율 글자 크기는 시트 전체를, 발주처사정율은 손으로 붙여 넣은 최근 행의 글자 크기를 건수대로 함께 맞춥니다. 예비기초금액은 천 단위 쉼표로, 10억 이상인데 색이 없는 칸은 초록 등 그 파일의 10억 색으로 칠합니다. '1등투찰율_년도별'·'발주처사정율_년도별' 시트도 함께 채우고, 새해 공고가 있으면 그 해의 열을 만듭니다. 고른 파일은 바뀌지 않습니다.">엑셀에 이어 쓰기</button>
          <button disabled={!!busy || !rows.length} onClick={() => milRef.current.click()} style={btn} title="쓰던 군부대 엑셀을 고르면, 대장에만 있는 국방전자조달 공고를 '군부대기초자료' 시트 2행부터 최신순으로 끼워 넣은 새 파일을 만듭니다. 기존 행은 그만큼 아래로 밀립니다. 1등투찰율과 발주처사정율은 같은 구간 건수대로 글자를 키우고, 같은 구간에 같은 발주처가 2건 이상이면 빨강으로 합니다(1등투찰율은 시트 전체). 개찰일·10억 색은 년도별 파일과 같은 규칙입니다. '1등투찰율_년도별'·'발주처사정율_년도별' 시트도 함께 채우고, 새해 공고가 있으면 그 해의 열을 만듭니다. 고른 파일은 바뀌지 않습니다.">군부대 엑셀에 이어 쓰기</button>
        </span>
        <input ref={seedRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onSeed(f); }} />
        <input ref={appendRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onAppend(f, false); }} />
        <input ref={milRef} type="file" accept=".xlsx" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onAppend(f, true); }} />
      </div>

      {busy && <div style={{ padding: "8px 12px", marginBottom: 10, background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8, color: C.txm, fontSize: 12 }}>{busy}</div>}
      {note && <div style={{ padding: "8px 12px", marginBottom: 10, background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8, color: note.type === "err" ? "#ef6f6f" : "#5dca96", fontSize: 12 }}>{note.text}</div>}
      {rep && (
        <div style={{ padding: "10px 12px", marginBottom: 10, background: C.bg2, border: "1px solid " + C.bdr, borderRadius: 8, fontSize: 12, color: C.txt }}>
          {result.bytes ? (
            <>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                새 행 {rep.added.toLocaleString()}건 · 글자 크기·색이 바뀌는 기존 칸 {rep.sheets.reduce((s, x) => s + x.bumped, 0).toLocaleString()}개 · 시트 {rep.sheets.filter(x => x.added || x.bumped).length}장
              </div>
              {rep.sheets.map(x => <div key={x.name} style={{ color: C.txm }}>{x.name}: {x.skipped ? `건너뜀 — ${x.skipped}` : x.added ? `${x.firstRow}~${x.lastRow}행에 ${x.added}건, 바뀐 기존 칸 ${x.bumped}개` : x.bumped ? `새 행 없음, 바뀐 기존 칸 ${x.bumped}개` : "새 행 없음"}</div>)}
              {yearResult}
              <div style={{ color: C.txm, marginTop: 4 }}>받은 파일을 엑셀로 열어 확인한 뒤 쓰던 파일을 바꾸세요. {rep.added ? (result.military ? "새 행은 2행부터 최신순으로 있고, 기존 행은 그만큼 아래로 밀렸습니다." : "새 행은 맨 아래에 있습니다.") : "기초자료에는 새 행이 없고 기존 칸의 서식(글자 크기·색·숫자 형식)만 맞췄습니다."} 고른 파일은 바뀌지 않았습니다.</div>
              <div style={{ marginTop: 8, display: "flex", gap: 6, alignItems: "center" }}>
                <button onClick={download} style={{ ...btn, background: C.gold, color: C.bg, fontWeight: 600, border: "none" }}>내려받기</button>
                <span style={{ color: C.txd }}>{result.name}</span>
                <button onClick={() => setResult(null)} style={{ ...btn, marginLeft: "auto" }}>닫기</button>
              </div>
            </>
          ) : <div>{result.military ? "추가할 새 행이 없습니다 — 고른 파일에 대장의 국방전자조달 공고가 이미 모두 있고 1등투찰율 글자 크기·색도 맞습니다." : "추가할 새 행이 없습니다 — 고른 파일에 대장의 나라장터 공고가 이미 모두 있고 글자 크기도 맞습니다."} <button onClick={() => setResult(null)} style={{ ...btn, marginLeft: 8 }}>닫기</button>{yearResult}</div>}
          {rep.notReady > 0 && <div style={{ color: C.txm, marginTop: 4 }}>결과 대기 {rep.notReady}건 — 예정가격·1순위금액이 아직 없어 다음에 넣습니다.</div>}
          {rep.notComputable.length > 0 && <div style={{ color: "#ef6f6f", marginTop: 4 }}>계산 불가 {rep.notComputable.length}건(넣지 않음): {rep.notComputable.slice(0, 5).join(", ")}{rep.notComputable.length > 5 ? " 외" : ""}</div>}
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: 24, color: C.txm, fontSize: 13, lineHeight: 1.7 }}>
          처음이라면 <b>기준 파일에서 채우기</b>로 쓰던 년도별_나라장터자료 파일을 한 번 올려 주세요.<br />
          그 뒤로는 인포21C 나의투찰성향 엑셀을 데이터 탭에 올리면 이 표에 더해집니다.
        </div>
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12, color: C.txm }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }} title="년도별_나라장터자료 파일에는 나라장터 공고만 들어갑니다. 끄면 국방전자조달·한전 등 다른 곳의 공고도 보입니다.">
              <input type="checkbox" checked={g2bOnly} onChange={e => reset(setG2bOnly)(e.target.checked)} />나라장터만
            </label>
            <select value={year} onChange={e => reset(setYear)(e.target.value)} style={ctl}>
              <option value="">전체 연도</option>
              {years.map(y => <option key={y} value={y}>{y}년</option>)}
            </select>
            <input value={q} onChange={e => reset(setQ)(e.target.value)} placeholder="공고명·입찰번호·발주처 검색" style={{ ...ctl, minWidth: 240 }} />
            <select value={sort} onChange={e => reset(setSort)(e.target.value)} style={ctl}>
              <option value="od_desc">개찰일 최신순</option>
              <option value="seq_desc">번호순</option>
            </select>
            <span>표시 {Math.min(show, shown.length).toLocaleString()} / {shown.length.toLocaleString()}행</span>
          </div>
          <div style={{ overflowX: "auto", border: "1px solid " + C.bdr, borderRadius: 8 }}>
            <table style={{ borderCollapse: "collapse", fontSize: 12, width: "100%", minWidth: 1180 }}>
              <thead>
                <tr style={{ background: C.bg3, color: C.txm }}>
                  {COLS.map(c => <th key={c.label} style={{ ...cell, ...colW(c), padding: "6px 6px", textAlign: c.num ? "right" : "left", fontWeight: 600 }}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, show).map(r => (
                  <tr key={r.pn_no}>
                    {COLS.map(c => {
                      const v = c.get(r);
                      return <td key={c.label} title={c.label === "자사순위" ? undefined : String(v)} style={{ ...cell, ...colW(c), textAlign: c.num ? "right" : "left", color: C.txt }}>{c.label === "자사순위" ? rankCell(v) : v}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length > show && <div style={{ textAlign: "center", marginTop: 10 }}><button onClick={() => setShow(show + STEP)} style={btn}>더 보기 (+{STEP})</button></div>}
          {shown.length === 0 && <div style={{ padding: 16, color: C.txd, fontSize: 12 }}>조건에 맞는 행이 없습니다.</div>}
        </>
      )}
    </div>
  );
}
