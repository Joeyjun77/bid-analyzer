// 자사 투찰 대장 → 사용자의 "년도별_나라장터자료" 엑셀에 새 행 이어 쓰기 (스펙 .scratch/my-bid-ledger/spec.md §6.4)
// 엑셀을 통째로 다시 쓰지 않는다. xlsx(zip) 안의 두 시트 XML에 새 행만 끼워 넣고, 다른 항목은 압축된 바이트째 그대로 옮긴다.
// 원본 바이트는 건드리지 않고 새 바이트를 돌려준다(저장 이름은 부르는 쪽이 새로 짓는다).

import { SEED_HEADER, isG2bNotice, isD2bNotice, firstNum, firstPlaceRate, isCostFloor } from "./myLedger.js";

// 시트마다 다른 것: 넣을 공고(pick), 새 행 자리(top = 2행에 끼우고 기존 행을 민다), 1등투찰율도 같은 구간·같은 발주처면 빨강으로 할지(kRed), 밀린 짝/홀 색 번호(backlog)
// goyang: 년도별 시트에서 녹색으로 칠할 "고양"을 찾는 열(나라장터는 발주처, 군부대는 공고명까지 — 사용자 결정 2026-12-19)
// sameYear: 이미 있는 공고를 번호+개찰 연도로 가린다(번호를 해마다 다시 쓰는 곳)
const G2B = { pick: isG2bNotice, top: false, kRed: false, backlog: { K: 13800, L: 14931 }, sameYear: false, goyang: ["D"] };
// 군부대 엑셀은 최신이 맨 위이고, 1등투찰율의 빨강도 발주처사정율과 같은 규칙이다(사용자 파일의 빨강 80칸 전부, 사용자 요청 2026-12-19)
// 국방전자조달 번호는 해마다 다시 쓴다(LNG0384-1이 2021년·2026년에 따로 있다)
const D2B = { pick: isD2bNotice, top: true, kRed: true, backlog: null, sameYear: true, goyang: ["C", "D"] };
const YEARLY = { main: "기초자료", sheets: ["기초자료", "발주처사정율정리"], opt: G2B, missing: "'기초자료' 시트를 찾지 못했습니다 — 년도별_나라장터자료 파일이 맞는지 확인해 주세요" };
const MILITARY = { main: "군부대기초자료", sheets: ["군부대기초자료"], opt: D2B, missing: "'군부대기초자료' 시트를 찾지 못했습니다 — 군부대 엑셀이 맞는지 확인해 주세요" };
const COLS = "ABCDEFGHIJKLMNOPQRSTUVWXY".split("");
const NOT_XLSX = "엑셀(xlsx) 파일이 아니거나 암호가 걸려 있습니다";
const UNSUPPORTED = "이 파일의 압축 형식은 이어 쓰기를 지원하지 않습니다 — 엑셀에서 '다른 이름으로 저장'한 파일로 다시 해 주세요";

// 사정율 칸 글자 크기 = 그 시트에서 같은 0.001 구간에 든 건수 (사용자 파일에서 역산한 규칙, 스펙 §3.3)
const SIZES = [8, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48];
export const fontSizeFor = n => (n >= 17 ? 50 : SIZES[Math.max(n, 1) - 1]);
// 화면(0.0000)에 보이는 4자리로 반올림한 뒤 0.001 버림. 1등투찰율은 수식 값이라 소수점 뒤가 길다(2026-12-16). 1e-7은 100.472가 100471.999…로 떨어지는 것을 막는다
export const rateBucket3 = v => Math.floor(Math.round(v * 1e4) / 10 + 1e-7);
// 사정율 칸 채움색 = 소수 첫째 자리가 짝수냐 홀수냐(0.1 단위 띠). 색 자체는 그 파일에서 많이 쓰인 것을 따른다 (스펙 §3.3)
const oddTenth = v => Math.floor(v * 10 + 1e-7) & 1;
const RED = '<color rgb="FFFF0000"/>', BLACK = '<color theme="1"/>';
// 공고명 끝의 꼬리말(예: "//(고양시)")과 예비기초금액 10억 — 사용자 파일에서 그 칸의 색이 갈리는 기준 (스펙 §3.3)
const tailTag = s => (String(s ?? "").match(/\/\/\s*\(([^)]*)\)\s*$/) || [])[1] ?? "";
const BIG_BA = 1e9;
// 개찰일 칸 색 = 개찰 연도(2025 진한 빨강·2026 연한 빨강 …). 글자 "26-12-07 11:00"의 앞 두 자리, 날짜가 숫자로 든 옛 칸은 null
const odYear = s => (String(s ?? "").match(/^(\d\d)-\d\d-\d\d/) || [])[1] ?? null;
// G2B.backlog = 사용자가 짝/홀 색을 아직 안 칠한 구간의 첫 번호. 이 번호부터는 기존 칸도 칠한다(사용자 결정 2026-12-13). 그 앞의 다른 색은 일부러 둔 것
// 새 행의 칸 서식을 고를 때 보는 최근 행 수
const RECENT = 200;

const dec = new TextDecoder(), enc = new TextEncoder();
const ENT = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const unesc = s => s.replace(/&(?:(lt|gt|quot|apos|amp)|#(\d+)|#x([0-9a-fA-F]+));/g, (m, n, d, h) => (n ? ENT[n] : String.fromCodePoint(d ? +d : parseInt(h, 16))));
// XML에 넣을 수 없는 제어 문자는 뺀다(하나라도 있으면 엑셀이 파일 손상으로 본다)
const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
const squash = s => String(s ?? "").replace(/\s+/g, "");
const withS = (attrs, s) => (/\bs="\d+"/.test(attrs) ? attrs.replace(/\bs="\d+"/, `s="${s}"`) : ` s="${s}"` + attrs);

// 글꼴 또는 글자 조각의 크기·빨강(FFC00000은 옛 빨강)
const lookOf = font => ({ pt: +(attr(font.match(/<sz\b[^>]*>/)?.[0] ?? "", "val") ?? 11), red: /<color\b[^>]*rgb="FF(FF|C0)0000"/.test(font) });

// 서식 표: "같은 서식인데 글자 크기·글자색·채움만 다른 것"을 찾고, 없으면 끝에 더한다
function openStyles(xml) {
  const fm = xml.match(/<fonts\b([^>]*)>([\s\S]*?)<\/fonts>/), xm = xml.match(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/);
  if (!fm || !xm) throw new Error("서식 표(styles.xml)를 읽지 못했습니다");
  const fonts = fm[2].match(/<font\b[^>]*\/>|<font\b[^>]*>[\s\S]*?<\/font>/g) || [];
  const xfs = xm[2].match(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g) || [];
  const lm = xml.match(/<fills\b([^>]*)>([\s\S]*?)<\/fills>/), fills = lm?.[2].match(/<fill\b[^>]*\/>|<fill\b[^>]*>[\s\S]*?<\/fill>/g) || [];
  const n0 = [fonts.length, xfs.length, fills.length], cache = new Map();
  const fmtCode = Object.fromEntries([...xml.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const COMMA_BUILTIN = new Set([3, 4, 37, 38, 39, 40, 41, 42, 43, 44]); // 엑셀 기본 숫자 형식 중 천 단위 쉼표가 있는 것
  // 글꼴의 하위 항목 하나를 바꾸거나 넣는다(글꼴 안 항목은 순서가 자유롭다)
  const setChild = (font, tag, child) => {
    const re = new RegExp(`<${tag}\\b[^>]*/>`);
    if (re.test(font)) return font.replace(re, child);
    return /^<font\b[^>]*\/>$/.test(font) ? `<font>${child}</font>` : font.replace(/^<font\b[^>]*>/, m => m + child);
  };
  const setAttr = (xf, name, v) => (new RegExp(`\\b${name}="`).test(xf) ? xf.replace(new RegExp(`\\b${name}="[^"]*"`), `${name}="${v}"`) : xf.replace(/^<xf\b/, `<xf ${name}="${v}"`));
  const xfAt = s => { const xf = xfs[s]; if (!xf) throw new Error("서식 번호 " + s + "가 서식 표에 없습니다"); return xf; };
  const fontOf = s => fonts[+(attr(xfAt(s), "fontId") ?? 0)] ?? "<font/>";
  return {
    look: s => lookOf(fontOf(s)),
    fontName: s => attr(fontOf(s).match(/<name\b[^>]*>/)?.[0] ?? "", "val") ?? "Calibri",
    fillId: fill => { const i = fills.indexOf(fill); return i < 0 ? fills.push(fill) - 1 : i; },
    fillOf: s => +(attr(xfAt(s), "fillId") ?? 0),
    // 천 단위 쉼표가 있는 숫자 형식이면 그 번호, 아니면 null
    commaFmt: s => { const id = +(attr(xfAt(s), "numFmtId") ?? 0); return COMMA_BUILTIN.has(id) || (fmtCode[id] ?? "").includes(",") ? id : null; },
    // 글자 크기·글자색·채움을 뺀 서식 모양(숫자 형식·글꼴 이름·테두리·정렬 등). 같은 모양이면 같은 칸 서식으로 본다
    shapeOf: s => { const xf = xfAt(s); return xf.replace(/\s(fontId|fillId|applyFill)="[^"]*"/g, "") + (fonts[+(attr(xf, "fontId") ?? 0)] ?? "").replace(/<(sz|color)\b[^>]*\/>/g, ""); },
    // base 서식에서 글자 크기(pt, null이면 그대로), 채움(fillId, null이면 그대로), 글자색(red: true 빨강 · false 빨강이면 검정으로 · null 그대로),
    // 숫자 형식(numFmt, null이면 그대로)만 바꾼 서식 번호
    variant(base, pt, fillId = null, red = null, numFmt = null) {
      const key = base + ":" + pt + ":" + fillId + ":" + red + ":" + numFmt;
      if (cache.has(key)) return cache.get(key);
      const xf = xfAt(base), font0 = fonts[+(attr(xf, "fontId") ?? 0)] ?? "<font/>";
      let font = font0, want = xf;
      if (pt != null && +(attr(font.match(/<sz\b[^>]*>/)?.[0] ?? "", "val") ?? NaN) !== pt) font = setChild(font, "sz", `<sz val="${pt}"/>`);
      const isRed = /<color\b[^>]*rgb="FFFF0000"/.test(font);
      if (red === true && !isRed) font = setChild(font, "color", RED);
      if (red === false && isRed) font = setChild(font, "color", BLACK);
      if (font !== font0) {
        let fi = fonts.indexOf(font);
        if (fi < 0) fi = fonts.push(font) - 1;
        want = setAttr(want, "fontId", fi);
      }
      if (fillId != null && fillId !== +(attr(xf, "fillId") ?? 0)) want = setAttr(setAttr(want, "fillId", fillId), "applyFill", 1);
      if (numFmt != null && numFmt !== +(attr(xf, "numFmtId") ?? 0)) want = setAttr(setAttr(want, "numFmtId", numFmt), "applyNumberFormat", 1);
      let res = base;
      if (want !== xf) { res = xfs.indexOf(want); if (res < 0) res = xfs.push(want) - 1; }
      cache.set(key, res);
      return res;
    },
    // 바뀐 것이 없으면 null
    save() {
      if (fonts.length === n0[0] && xfs.length === n0[1] && fills.length === n0[2]) return null;
      const count = (attrs, n) => (/\bcount="\d+"/.test(attrs) ? attrs.replace(/\bcount="\d+"/, `count="${n}"`) : attrs);
      return xml.replace(fm[0], () => `<fonts${count(fm[1], fonts.length)}>${fonts.join("")}</fonts>`)
        .replace(lm?.[0] ?? "", () => (lm ? `<fills${count(lm[1], fills.length)}>${fills.join("")}</fills>` : ""))
        .replace(xm[0], () => `<cellXfs${count(xm[1], xfs.length)}>${xfs.join("")}</cellXfs>`);
    },
  };
}

// 위치(start·end)는 넘겨받은 글자(sheetData 안쪽) 기준
function scanRows(body) {
  const rows = [], re = /<row r="(\d+)"[^>]*\/>|<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let m;
  while ((m = re.exec(body))) rows.push({ r: +(m[1] || m[2]), start: m.index, end: m.index + m[0].length, open: m[0].slice(0, m[0].indexOf(">") + 1), inner: m[3] || "", xml: m[0] });
  return rows;
}
// 칸 위치 = 행 시작 + 행 여는 태그 길이 + 행 안 위치 (여는 태그 길이를 빼먹으면 옆 칸을 망가뜨린다)
function cellsOf(row, want) {
  const out = {}, re = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let c;
  while ((c = re.exec(row.inner))) {
    if (want && !want.has(c[1])) continue;
    const t = attr(c[2], "t"), s = attr(c[2], "s"), inner = c[3] || "";
    const raw = t === "inlineStr" ? [...inner.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(x => x[1]).join("") : (inner.match(/<v>([^<]*)<\/v>/) || [])[1];
    out[c[1]] = { at: row.start + row.open.length + c.index, head: `<c r="${c[1]}${row.r}"`, attrs: c[2], s: s == null ? null : +s, t, raw, inner };
  }
  return out;
}
const textOf = (c, sst) => (!c || c.raw == null ? null : c.t === "s" ? sst[+c.raw] ?? null : unesc(c.raw));
const numOf = c => (c && c.raw != null && c.raw !== "" && (c.t == null || c.t === "n") && Number.isFinite(+c.raw) ? +c.raw : null);
const WANT = new Set(["A", "B", "C", "D", "F", "G", "K", "L"]);

// 행을 k칸 아래로 밀 때: 2행부터의 칸 주소를 k만큼 내린다(엑셀이 1행 아래에 행을 끼울 때와 같다). 함수 이름(LOG10() 같은 것)은 건드리지 않는다
const MAX_ROW = 1048576;
const shiftRefs = (s, k) => s.replace(/(?<![A-Za-z0-9_.])(\$?[A-Z]{1,3}\$?)(\d+)(?![\d(A-Za-z_])/g, (m, c, d) => (+d >= 2 ? c + Math.min(+d + k, MAX_ROW) : m));
const shiftAttrs = (s, k) => s.replace(/\b(ref|sqref|activeCell|topLeftCell)="([^"]*)"/g, (m, a, v) => `${a}="${shiftRefs(v, k)}"`);
function shiftRows(body, k) {
  return body.replace(/<row r="(\d+)"/g, (m, r) => `<row r="${+r + k}"`)
    .replace(/<c r="([A-Z]+)(\d+)"/g, (m, c, r) => `<c r="${c}${+r + k}"`)
    .replace(/<f\b([^>]*)>([^<]*)<\/f>/g, (m, a, f) => {
      if (/[!"\[]/.test(f)) throw new Error("다른 시트·글자가 든 수식이 있어 행을 밀 수 없습니다 — 파일을 만들지 않았습니다");
      return `<f${shiftAttrs(a, k)}>${shiftRefs(f, k)}</f>`;
    });
}

// 돌려주는 값: { skipped } | { info, pns, notReady, notComputable, xml(바뀐 것이 없으면 null) }
// resizeFrom: 이 번호부터의 기존 행도 발주처사정율 크기·빨강을 새 행처럼 다시 맞춘다(손으로 붙여 넣어 크기를 안 맞춘 행, 2026-12-14)
function appendToSheet(name, xml, sst, styles, ledgerRows, resizeFrom, opt) {
  const sd0 = xml.indexOf("<sheetData>"), sd1 = xml.indexOf("</sheetData>");
  if (sd0 < 0 || sd1 < 0) return { skipped: "자료 행이 없습니다" };
  const head = xml.slice(0, sd0 + 11), body = xml.slice(sd0 + 11, sd1), tail = xml.slice(sd1);
  const rows = scanRows(body);
  if (rows.length !== (body.match(/<row[ >/]/g) || []).length) return { skipped: "행을 읽지 못했습니다" };

  const hdr = cellsOf(rows.find(x => x.r === 1) || { inner: "", start: 0, open: "", r: 1 });
  for (let i = 0; i < SEED_HEADER.length; i++) {
    const got = squash(textOf(hdr[COLS[i]], sst));
    if (got !== squash(SEED_HEADER[i])) return { skipped: `머리글이 다릅니다(${i + 1}번째 열 '${got}')` };
  }

  // 자료 행 = 공고번호가 있고 발주처사정율(L)이 숫자인 행
  const data = [], have = new Set(); // have = 이미 있는 공고(발주처사정율이 비어 있어도 다시 넣지 않는다)
  const keyOf = (pn, od) => (opt.sameYear ? pn + "|" + (odYear(od) ?? "?") : pn); // 연도를 못 읽은 칸("?")은 어느 해와도 같은 공고로 본다
  for (const row of rows) {
    if (row.r === 1) continue;
    const cs = cellsOf(row, WANT), pn = (textOf(cs.B, sst) || "").trim(), l = numOf(cs.L);
    if (pn) have.add(keyOf(pn, textOf(cs.F, sst)));
    if (pn && l != null) data.push({ row, cs, pn, seq: numOf(cs.A), k: numOf(cs.K), l, ag: squash(textOf(cs.D, sst)), c: textOf(cs.C, sst), f: textOf(cs.F, sst), g: numOf(cs.G) });
  }
  const tmpl = data.reduce((a, b) => (b.seq != null && (!a || b.seq > a.seq) ? b : a), null); // 번호가 가장 큰 행 = 가장 최근에 넣은 행
  if (!tmpl) return { skipped: "번호와 발주처사정율이 있는 자료 행이 없습니다" };
  // 값이 하나라도 있는 가장 아래 행. 자료 행이 아니어도(메모 등) 덮어쓰지 않는다
  const last = rows.reduce((a, b) => (/<(v|is)[\s>]/.test(b.inner) && b.r > a.r ? b : a), tmpl.row);

  const cand = ledgerRows.filter(r => opt.pick(r.pn_no) && !have.has(keyOf(r.pn_no.trim(), r.od)) && !have.has(keyOf(r.pn_no.trim(), null)));
  const fresh = [], notComputable = [];
  let notReady = 0;
  for (const r of cand) {
    if (!(r.xp > 0) || !(r.bp > 0)) { notReady++; continue; } // 결과가 아직 없다(빈 값·0) — 다음 번에 넣는다
    const k = firstPlaceRate(r), l = firstNum(r.ar1_text);
    if (k == null || l == null) notComputable.push(r.pn_no); else fresh.push({ r, k, l });
  }
  fresh.sort((a, b) => (a.r.od || "").localeCompare(b.r.od || "") || a.r.pn_no.localeCompare(b.r.pn_no));
  const info = { name, added: fresh.length, bumped: 0, firstRow: null, lastRow: null, skipped: null };
  const redo = resizeFrom == null ? [] : data.filter(d => d.seq >= resizeFrom);
  // kRed 시트(군부대)는 새 행이 없어도 1등투찰율을 맞춘다
  if (!fresh.length && !redo.length && !opt.kRed) return { info, pns: [], notReady, notComputable, xml: null };

  const top = opt.top, first = top ? 2 : last.r + 1, lastNew = first + fresh.length - 1;
  const overlap = top ? [] : rows.filter(x => x.r >= first && x.r <= lastNew); // 그 자리에 있던 빈 서식 행 — 걷어 내고 넣는다
  const merged = [...tail.matchAll(/<mergeCell ref="[A-Z]+(\d+)(?::[A-Z]+(\d+))?"/g)].some(m => +m[1] <= lastNew && +(m[2] || m[1]) >= first);
  if (!top && fresh.length && (merged || overlap.some(x => x.inner.includes("<f")))) throw new Error(`'${name}' 시트: 새 행을 넣을 자리(${first}~${lastNew}행)에 수식 또는 병합 칸이 있습니다`);
  // 밀면 따라오지 못하는 것(표·메모·그림·확장 조건부 서식)이 있으면 만들지 않는다
  if (top && fresh.length && /<(tableParts|legacyDrawing|drawing)\b|<xm:sqref>/.test(tail)) throw new Error(`'${name}' 시트: 표·메모·그림이 있어 행을 밀 수 없습니다`);

  // 구간 건수 = 기존 자료 행 + 새 행
  const cnt = { K: new Map(), L: new Map() }, touched = { K: new Set(), L: new Set() };
  const inc = (col, v) => { const b = rateBucket3(v); cnt[col].set(b, (cnt[col].get(b) || 0) + 1); return b; };
  for (const d of data) { if (d.k != null) inc("K", d.k); inc("L", d.l); }
  for (const f of fresh) { touched.K.add(inc("K", f.k)); touched.L.add(inc("L", f.l)); }
  for (const d of redo) touched.L.add(rateBucket3(d.l)); // 1등투찰율은 아래에서 시트 전체를 맞춘다
  const sizeOf = (col, v) => fontSizeFor(cnt[col].get(rateBucket3(v)));

  // 채움색: 칸마다 "같은 갈래"의 기존 칸에서 가장 많이 쓰인 채움을 고른다(본보기 행 하나의 색을 베끼면 어긋난다).
  // 갈래 = 사정율은 소수 첫째 자리 짝/홀, 발주처는 이름, 공고명은 꼬리말, 개찰일은 연도, 예비기초금액은 10억 이상 여부. null이면 가를 수 없는 칸
  const kinds = (c, ag, g, k, l, f) => ({ C: tailTag(c), D: ag || null, F: odYear(f), G: g == null ? null : g >= BIG_BA, K: k == null ? null : oddTenth(k), L: oddTenth(l) });
  const votes = new Map();
  for (const d of data) for (const [col, kind] of Object.entries(kinds(d.c, d.ag, d.g, d.k, d.l, d.f))) {
    const cell = d.cs[col];
    if (kind == null || !cell) continue;
    const key = col + "|" + kind, m = votes.get(key) || votes.set(key, new Map()).get(key), f = styles.fillOf(cell.s ?? 0);
    m.set(f, (m.get(f) || 0) + 1);
  }
  // 그 갈래의 기존 칸이 없으면: 사정율은 본보기 행 색(null), 나머지는 색 없음(0) — 처음 보는 발주처에 남의 색을 입히지 않는다
  const fillFor = (col, kind) => [...(votes.get(col + "|" + kind) || [])].reduce((a, b) => (!a || b[1] > a[1] ? b : a), null)?.[0] ?? (col === "K" || col === "L" ? null : 0);

  const yearColored = [...votes.keys()].some(k => k.startsWith("F|")); // 개찰일이 글자로 든 칸이 하나도 없으면 연도 색 규칙이 없는 파일
  // 글자색: 같은 구간에 같은 발주처가 2건 이상이면 빨강. 발주처사정율은 새 행이 낀 묶음만, 1등투찰율(kRed)은 크기처럼 시트 전체를 본다
  const pair = new Map(), pairKey = (l, ag) => (ag ? rateBucket3(l) + "|" + ag : null);
  for (const f of fresh) { const key = pairKey(f.l, squash(f.r.ag)); if (key) pair.set(key, (pair.get(key) || 0) + 1); }
  for (const d of redo) { const key = pairKey(d.l, d.ag); if (key && !pair.has(key)) pair.set(key, 0); }
  for (const d of data) { const key = pairKey(d.l, d.ag); if (pair.has(key)) pair.set(key, pair.get(key) + 1); }
  const paired = (l, ag) => pair.get(pairKey(l, ag)) >= 2;
  const kPair = new Map();
  if (opt.kRed) for (const [k, ag] of [...data.map(d => [d.k, d.ag]), ...fresh.map(f => [f.k, squash(f.r.ag)])]) { const key = k != null && pairKey(k, ag); if (key) kPair.set(key, (kPair.get(key) || 0) + 1); }
  const kPaired = (k, ag) => kPair.get(pairKey(k, ag)) >= 2;

  // 예비기초금액: 천 단위 쉼표 형식은 그 시트에서 가장 많이 쓰인 것(없으면 #,##0). 앱이 넣은 152행이 쉼표 없는 '일반'이라
  // 최근 행 다수결이 그것을 되풀이했다(2026-12-16). 10억 이상인데 색이 없는 칸은 그 파일의 10억 색(사용자 파일은 초록)
  const commaVotes = new Map();
  for (const d of data) { const f = d.cs.G && styles.commaFmt(d.cs.G.s ?? 0); if (f != null) commaVotes.set(f, (commaVotes.get(f) || 0) + 1); }
  const COMMA = [...commaVotes].reduce((a, b) => (!a || b[1] > a[1] ? b : a), null)?.[0] ?? 3;
  const commaFor = s => (styles.commaFmt(s) == null ? COMMA : null);

  // 새 행이 들어간 구간은 기존 칸도 새 건수의 크기로(사용자 결정 2026-12-13), 밀린 번호대는 채움도. 그 밖의 칸은 건드리지 않는다
  const edits = [];
  for (const d of data) for (const col of ["K", "L"]) {
    const v = col === "K" ? d.k : d.l, c = d.cs[col];
    if (v == null) continue;
    // 1등투찰율 크기는 시트 전체를 건수대로(사용자 결정 2026-12-16 — 손으로 맞춘 예전 칸도 44%가 건수보다 작게 밀려 있었다)
    const pt = col === "K" || touched[col].has(rateBucket3(v)) ? sizeOf(col, v) : null, fill = fresh.length && opt.backlog && d.seq >= opt.backlog[col] ? fillFor(col, oddTenth(v)) : null; // 다시 맞추기만 할 때는 채움을 안 바꾼다
    const ns = styles.variant(c.s ?? 0, pt, fill, (col === "L" ? paired(v, d.ag) : kPaired(v, d.ag)) ? true : null);
    if (ns !== (c.s ?? 0)) { edits.push({ at: c.at, len: c.head.length + c.attrs.length, text: c.head + withS(c.attrs, ns) }); info.bumped++; }
  }
  // 예비기초금액: 쉼표는 앱 번호대만(그 앞의 '일반' 칸은 사용자가 둔 것), 10억 색은 시트 전체에서 색 없는 칸만(사용자 요청 2026-12-16)
  for (const d of data) {
    const c = d.cs.G;
    if (!c || d.g == null) continue;
    const fmt = resizeFrom != null && d.seq >= resizeFrom ? commaFor(c.s ?? 0) : null, fill = d.g >= BIG_BA && styles.fillOf(c.s ?? 0) === 0 ? fillFor("G", true) : null;
    const ns = styles.variant(c.s ?? 0, null, fill, null, fmt);
    if (ns !== (c.s ?? 0)) { edits.push({ at: c.at, len: c.head.length + c.attrs.length, text: c.head + withS(c.attrs, ns) }); info.bumped++; }
  }
  // 개찰일: 앱 번호대의 칸은 그 연도의 색으로(앱이 넣은 181행이 2025년 색을 베꼈다, 2026-12-16). 그 연도의 칸이 없으면 그대로
  for (const d of data) {
    const c = d.cs.F, y = odYear(d.f);
    if (!c || resizeFrom == null || !(d.seq >= resizeFrom) || !votes.has("F|" + y)) continue;
    const ns = styles.variant(c.s ?? 0, null, fillFor("F", y));
    if (ns !== (c.s ?? 0)) { edits.push({ at: c.at, len: c.head.length + c.attrs.length, text: c.head + withS(c.attrs, ns) }); info.bumped++; }
  }

  if (!fresh.length && !info.bumped) return { info, pns: [], notReady, notComputable, xml: null }; // 다시 맞출 칸이 이미 다 맞다

  // 새 행: 행 속성은 본보기 행, 칸 서식은 최근 행들에서 가장 많이 쓰인 모양(같으면 번호가 큰 쪽)의 가장 최근 칸.
  // 본보기 한 행이 예외 서식이면 새 행이 모두 따라가서다(2026-12-16). 사정율 두 칸의 크기·채움·글자색, 공고명·발주처·개찰일·예비기초금액의 채움은 위 규칙대로
  const tally = {};
  for (const d of data.filter(x => x.seq != null).sort((a, b) => a.seq - b.seq).slice(-RECENT))
    for (const [col, c] of Object.entries(cellsOf(d.row))) {
      const m = tally[col] || (tally[col] = new Map()), key = styles.shapeOf(c.s ?? 0);
      m.set(key, { n: (m.get(key)?.n || 0) + 1, s: c.s, seq: d.seq });
    }
  const tS = Object.fromEntries(Object.entries(tally).map(([col, m]) => [col, [...m.values()].reduce((a, b) => (b.n > a.n || (b.n === a.n && b.seq > a.seq) ? b : a))]));
  const sAttr = (col, s = tS[col]?.s) => (s == null ? "" : ` s="${s}"`);
  const num = (col, n, v, s) => (v == null ? `<c r="${col}${n}"${sAttr(col, s)}/>` : `<c r="${col}${n}"${sAttr(col, s)}><v>${v}</v></c>`);
  const str = (col, n, v, s) => {
    if (v == null || v === "") return `<c r="${col}${n}"${sAttr(col, s)}/>`;
    const t = esc(v);
    return `<c r="${col}${n}"${sAttr(col, s)} t="inlineStr"><is><t${t !== t.trim() ? ' xml:space="preserve"' : ""}>${t}</t></is></c>`;
  };
  const rowOpen = tmpl.row.open.replace(/ (hidden|collapsed)="[^"]*"/g, ""); // 본보기 행이 필터로 숨겨져 있어도 새 행은 보이게
  let seq = tmpl.seq;
  const rowsXml = fresh.map(({ r, k, l }, i) => {
    const n = top ? lastNew - i : first + i; // 맨 위에 끼울 때는 가장 최근 공고가 2행
    seq++;
    const p = (r.ar1_text || "").indexOf("("), kd = kinds(r.pn, squash(r.ag), r.ba, k, l, r.od);
    const tint = col => styles.variant(tS[col]?.s ?? 0, null, fillFor(col, kd[col]));
    return rowOpen.replace(/r="\d+"/, `r="${n}"`) + [
      num("A", n, seq), str("B", n, r.pn_no), str("C", n, r.pn, tint("C")), str("D", n, r.ag, tint("D")), str("E", n, r.cat), str("F", n, r.od, kd.F == null || !yearColored ? undefined : tint("F")),
      num("G", n, r.ba, styles.variant(tS.G?.s ?? 0, null, fillFor("G", kd.G), null, commaFor(tS.G?.s ?? 0))), num("H", n, r.av), num("I", n, r.xp), num("J", n, r.raw_cost),
      `<c r="K${n}"${sAttr("K", styles.variant(tS.K?.s ?? 0, sizeOf("K", k), fillFor("K", kd.K), kPaired(k, squash(r.ag))))}><f>${isCostFloor(r) ? `S${n}/(J${n}*98%)*100` : `(((S${n}-H${n})/P${n}%+H${n})/G${n})*100`}</f><v>${k}</v></c>`,
      `<c r="L${n}"${sAttr("L", styles.variant(tS.L?.s ?? 0, sizeOf("L", l), fillFor("L", kd.L), paired(l, squash(r.ag))))}><v>${l}</v></c>`,
      str("M", n, p < 0 ? "" : r.ar1_text.slice(p + 1)),
      str("N", n, r.own_adj_text), str("O", n, r.dev_text), str("P", n, r.fr_text), str("Q", n, r.own_ratio_text),
      num("R", n, r.own_bid), num("S", n, r.bp), num("T", n, r.bp_diff), num("U", n, r.floor_price), num("V", n, r.floor_diff), num("W", n, r.own_rank),
      str("X", n, r.co), str("Y", n, r.co_no),
    ].join("") + "</row>";
  });
  if (top) rowsXml.reverse();
  else edits.push({ at: last.end, len: (overlap.length ? overlap[overlap.length - 1].end : last.end) - last.end, text: rowsXml.join("") });
  edits.sort((a, b) => a.at - b.at);
  const parts = []; // 편집마다 글자 전체를 다시 잇지 않게, 조각을 모아 한 번에 잇는다
  let pos = 0;
  for (const e of edits) { parts.push(body.slice(pos, e.at), e.text); pos = e.at + e.len; }
  parts.push(body.slice(pos));
  let nb = parts.join(""), nh, nt = tail;
  if (top && fresh.length) {
    // 칸 서식을 바꾼 뒤 1행 아래를 통째로 밀고 그 자리에 새 행. 서식 편집은 2행부터라 1행 끝 위치는 그대로다
    const h = rows.find(x => x.r === 1), k = fresh.length;
    nb = nb.slice(0, h.end) + rowsXml.join("") + shiftRows(nb.slice(h.end), k);
    nh = shiftAttrs(head, k);
    nt = shiftAttrs(tail, k).replace(/<formula>([^<]*)<\/formula>/g, (m, f) => `<formula>${shiftRefs(f, k)}</formula>`);
  } else nh = head.replace(/<dimension ref="([A-Z]+\d+:[A-Z]+)(\d+)"\/>/, (s, a, b) => (+b >= lastNew ? s : `<dimension ref="${a}${lastNew}"/>`));

  // 자체 점검: 걷어 낸 자리 밖의 행은 F·G·K·L 서식 번호 말고 글자 하나 달라지면 안 된다
  const fail = why => { throw new Error(`자체 점검 실패('${name}' 시트): ${why} — 파일을 만들지 않았습니다`); };
  const after = new Map(scanRows(nb).map(x => [x.r, x]));
  const gone = new Set(overlap.map(x => x.r));
  const loose = s => s.replace(/(<c r="[FGKL]\d+")([^>]*?)\s*\bs="\d+"/g, "$1$2");
  if (after.size !== rows.length - overlap.length + fresh.length) fail("행 수가 맞지 않습니다");
  const moved = top ? fresh.length : 0; // 맨 위에 끼웠으면 기존 2행부터는 그만큼 아래에서, 행 번호·수식 주소만 다르게 있어야 한다
  for (const x of rows) {
    const at = x.r >= 2 ? x.r + moved : x.r;
    if (!gone.has(x.r) && loose(after.get(at)?.xml ?? "") !== loose(moved && x.r >= 2 ? shiftRows(x.xml, moved) : x.xml)) fail(x.r + "행이 달라졌습니다");
  }
  fresh.forEach((f, i) => { const at = top ? lastNew - i : first + i; if (textOf(cellsOf(after.get(at) || { inner: "" }, WANT).B, sst) !== f.r.pn_no) fail(at + "행에 새 행이 없습니다"); });

  if (fresh.length) { info.firstRow = first; info.lastRow = lastNew; }
  return { info, pns: fresh.map(f => f.r.pn_no), notReady, notComputable, xml: nh + nb + nt };
}

// ── 년도별 두 시트: A열 = 0.001 구간, 1행 = 개찰 연도(큰 해가 왼쪽), 칸 = 그 해·그 구간의 값들(4자리, 쉼표) — 사용자 요청 2026-12-19
// 이어 쓴 뒤의 기초자료를 정답으로 삼아 다른 칸만 고친다. 값·크기·빨강이 이미 같은 칸은 글자 하나 건드리지 않는다
const YEAR_SHEETS = [["K", "1등투찰율_년도별"], ["L", "발주처사정율_년도별"]];
const GREEN = '<color rgb="FF92D050"/>', PINK = '<color theme="5" tint="0.59999389629810485"/>';
const solid = c => `<fill><patternFill patternType="solid">${c.replace("<color", "<fgColor")}<bgColor indexed="64"/></patternFill></fill>`;
const YEAR_FILLS = { g: solid(GREEN), r: solid(PINK), b: `<fill><gradientFill degree="0"><stop position="0">${GREEN}</stop><stop position="1">${PINK}</stop></gradientFill></fill>` };
const colNum = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = n => (n > 26 ? colName(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));
const to4 = v => (Math.round(v * 1e4) / 1e4).toFixed(4);
const NUM_LIST = /^\s*\d+(\.\d+)?(\s*,\s*\d+(\.\d+)?)*\s*$/;
// 개찰일 → 연도. 글자 "26-12-07 …"·"2026-12-07", 엑셀 날짜 숫자(글자로 든 것도). 못 읽으면 null
function openYear(c, sst) {
  const s = (textOf(c, sst) ?? "").trim(), m = s.match(/^(?:20)?(\d\d)[-./]/);
  if (m) return 2000 + +m[1];
  return /^\d{5}(\.\d+)?$/.test(s) ? new Date(Math.round((+s - 25569) * 864e5)).getUTCFullYear() : null;
}
// 기초자료의 값 칸들(파일 순서)
function yearItems(mainXml, sst, styles, opt) {
  const out = { K: [], L: [] };
  for (const row of scanRows(mainXml.slice(mainXml.indexOf("<sheetData>") + 11, mainXml.indexOf("</sheetData>")))) {
    if (row.r === 1) continue;
    const cs = cellsOf(row, WANT), pn = (textOf(cs.B, sst) || "").trim();
    if (!pn) continue;
    const it = { pn, y: openYear(cs.F, sst), green: opt.goyang.some(c => (textOf(cs[c], sst) || "").includes("고양")), big: +(textOf(cs.G, sst) ?? "").replace(/,/g, "") >= BIG_BA };
    for (const col of ["K", "L"]) { const v = numOf(cs[col]); if (v != null) out[col].push({ ...it, u: rateBucket3(v), t: to4(v), ...styles.look(cs[col].s ?? 0) }); }
  }
  return out;
}
// lastYear: 새로 만들 수 있는 가장 큰 해(대장의 개찰일) — 개찰일 오타가 먼 미래의 열을 만들지 않게. isNew: 이번에 넣은 공고인지
// 돌려주는 값: { info, xml(바뀐 것이 없으면 null) }
async function fillYearSheet(name, xml, items, { sst, siXml, styles, lastYear, isNew, isReferenced }) {
  const info = { name, added: 0, removed: 0, changed: 0, newYears: [], undated: [], outside: [], blocked: [], skipped: null };
  const skip = why => ({ info: { ...info, newYears: [], undated: [], outside: [], skipped: why }, xml: null });
  const sd0 = xml.indexOf("<sheetData>"), sd1 = xml.indexOf("</sheetData>");
  if (sd0 < 0 || sd1 < 0) return skip("자료 행이 없습니다");
  let head = xml.slice(0, sd0 + 11);
  const body = xml.slice(sd0 + 11, sd1), tail = xml.slice(sd1), rows = scanRows(body);
  if (rows.length !== (body.match(/<row[ >/]/g) || []).length) return skip("행을 읽지 못했습니다");
  const grid = rows.map(row => ({ row, cells: new Map(Object.entries(cellsOf(row)).map(([c, x]) => [colNum(c), x])) }));
  const header = grid.find(g => g.row.r === 1)?.cells ?? new Map();
  const colOf = new Map(); // 연도 → 지금 열
  for (const [n, c] of header) { const y = +(textOf(c, sst) ?? ""); if (n > 1 && y >= 2000 && y < 2100 && !colOf.has(y)) colOf.set(y, n); }
  if (!colOf.size) return skip("1행에 연도가 없습니다");
  const bucketRow = new Map(); // 0.001 구간 → 그 행
  for (const g of grid) { const a = g.cells.get(1), v = g.row.r > 1 && a ? +(textOf(a, sst) ?? "") : 0, u = Math.round(v * 1000); if (u > 0 && !bucketRow.has(u)) { bucketRow.set(u, g); g.u = u; } }
  const votes = new Map();
  for (const g of bucketRow.values()) for (const n of colOf.values()) { const c = g.cells.get(n); if (c?.raw != null && c.s != null) votes.set(c.s, (votes.get(c.s) || 0) + 1); }
  const tmpl = [...votes].reduce((a, b) => (!a || b[1] > a[1] ? b : a), null)?.[0];
  if (tmpl == null) return skip("값이 든 칸이 없어 칸 서식을 정하지 못했습니다");

  const partsOf = c => { const s = textOf(c, sst); return s != null && NUM_LIST.test(s) ? s.split(",").map(x => to4(+x)) : []; };
  const minYear = Math.min(...colOf.keys()), maxYear = Math.max(lastYear, ...colOf.keys());
  const want = new Map(), key = (u, y) => u + "|" + y, put = it => (want.get(key(it.u, it.y)) || want.set(key(it.u, it.y), []).get(key(it.u, it.y))).push(it);
  const lost = [];
  for (const it of items) {
    if (!bucketRow.has(it.u)) { if (isNew(it.pn)) info.outside.push(it.pn); continue; }
    if (it.y >= minYear && it.y <= maxYear) put(it); else lost.push(it);
  }
  // 개찰일로 연도를 알 수 없는 행: 그 구간의 어느 해 칸에 임자 없는 같은 값이 이미 있으면 그 해로 본다
  const count = (list, t) => list.filter(x => x === t).length;
  for (const it of lost) {
    const g = bucketRow.get(it.u), y = [...colOf.keys()].find(q => count(partsOf(g.cells.get(colOf.get(q))), it.t) > count((want.get(key(it.u, q)) || []).map(x => x.t), it.t));
    if (y) put({ ...it, y }); else info.undated.push(it.pn);
  }

  // 새해 열: 그보다 작은 해 가운데 가장 왼쪽 열 자리에 끼우고, 그 열부터 오른쪽으로 민다
  const oldAt = new Map([...colOf].map(([y, n]) => [n, y])), inserted = [], moved = n => inserted.reduce((m, p) => (m >= p ? m + 1 : m), n);
  info.newYears = [...new Set([...want.values()].map(v => v[0].y))].filter(y => !colOf.has(y)).sort((a, b) => a - b);
  if (info.newYears.length) {
    const what = `${info.newYears.join("·")}년 열을 만들지 못했습니다`;
    const block = tail.match(/<(autoFilter|mergeCells|conditionalFormatting|dataValidations|hyperlinks|drawing|legacyDrawing|tableParts|extLst)\b/);
    if (block || body.includes("<f")) return skip(`${what} — 이 시트의 필터·병합·메모·조건부 서식·수식을 지우고 다시 해 주세요`);
    if (await isReferenced(name, true)) return skip(`${what} — 다른 시트의 수식이나 인쇄 영역·이름이 이 시트를 가리키고 있습니다`);
  }
  const styleOfHeader = new Map();
  for (const y of info.newYears) {
    const below = [...colOf].filter(([q]) => q < y).reduce((a, b) => (b[1] < a[1] ? b : a)), p = below[1];
    styleOfHeader.set(y, styleOfHeader.get(below[0]) ?? header.get([...oldAt].find(([, q]) => q === below[0])?.[0])?.s);
    for (const [q, n] of colOf) if (n >= p) colOf.set(q, n + 1);
    colOf.set(y, p);
    inserted.push(p);
    head = head.replace(/<col\b[^>]*>/g, m => { const a = +attr(m, "min"), b = +attr(m, "max"); return b < p ? m : a > p && a >= 16384 ? "" : m.replace(/\bmin="\d+"/, `min="${a > p ? a + 1 : a}"`).replace(/\bmax="\d+"/, `max="${Math.min(b + 1, 16384)}"`); })
      .replace(/<dimension ref="([A-Z]+\d+):([A-Z]+)(\d+)"\/>/, (m, a, c, r) => `<dimension ref="${a}:${colName(colNum(c) + 1)}${r}"/>`);
  }

  // 지금 칸의 값마다 크기·빨강. 엑셀은 칸 서식과 같은 첫 조각의 서식을 생략한다
  const looksOf = c => {
    const own = styles.look(c.s ?? 0), runs = (c.t === "s" ? siXml[+c.raw] ?? "" : c.inner).match(/<r>[\s\S]*?<\/r>/g);
    if (!runs) return partsOf(c).map(() => own);
    return runs.flatMap(x => { const l = x.includes("<rPr>") ? lookOf(x) : own; return [...x.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(m => m[1]).join("").split(",").filter(q => q.trim()).map(() => l); });
  };
  const widthOf = n => { const c = (head.match(/<col\b[^>]*>/g) || []).find(m => +attr(m, "min") <= n && n <= +attr(m, "max")); return +((c && attr(c, "width")) ?? 9) * 7 + 5; };
  const px = new Map([...colOf].map(([y, n]) => [y, widthOf(n)]));
  const baseHeight = +(attr(head.match(/<sheetFormatPr\b[^>]*>/)?.[0] ?? "", "defaultRowHeight") ?? 15);
  // 줄 바꿈을 어림해 모두 보이는 행 높이(pt). 숫자 폭은 글자 크기의 약 절반
  const heightOf = (v, width) => {
    let w = 0, line = 0, sum = 0;
    for (const z of v) { const tw = z.pt * 5.4; if (w && w + tw > width - 8) { sum += line; w = 0; line = 0; } w += tw + z.pt; line = Math.max(line, z.pt * 1.35); }
    return sum + line;
  };
  const years = [...colOf.keys()], out = [], expect = new Map();
  let pos = 0;
  for (const { row, cells, u } of grid) {
    const next = []; // [열, 칸 XML]
    let dirty = inserted.length > 0, high = 0;
    const keep = (n, c) => next.push([moved(n), `<c r="${colName(moved(n))}${row.r}"${c.attrs}${c.inner ? `>${c.inner}</c>` : "/>"}`]);
    for (const [n, c] of cells) if (u == null || !oldAt.has(n)) keep(n, c);
    if (row.r === 1) for (const y of info.newYears) { const s = styleOfHeader.get(y); next.push([colOf.get(y), `<c r="${colName(colOf.get(y))}1"${s == null ? "" : ` s="${s}"`}><v>${y}</v></c>`]); }
    if (u != null) for (const y of years) {
      const n = [...oldAt].find(([, q]) => q === y)?.[0], c = cells.get(n), has = c ? partsOf(c) : [], v = (want.get(key(u, y)) || []).sort((a, b) => a.t - b.t);
      if (c && c.raw != null && !has.length && (textOf(c, sst) ?? "").trim()) { keep(n, c); if (v.length) info.blocked.push(`${y}년 ${(u / 1000).toFixed(3)}`); continue; }
      const now = v.map(x => x.t), same = has.slice().sort((a, b) => a - b).join() === now.join();
      if (now.length) expect.set(colOf.get(y) + "|" + row.r, now.join(", "));
      high = Math.max(high, heightOf(v, px.get(y)));
      if (same && has.join() === now.join() && (!c || looksOf(c).map(l => l.pt + ":" + l.red).join() === v.map(l => l.pt + ":" + l.red).join())) { if (c) keep(n, c); continue; }
      dirty = true; info.changed++;
      for (const t of new Set([...has, ...now])) { const d = count(now, t) - count(has, t); if (d > 0) info.added += d; else info.removed -= d; }
      if (!v.length) continue;
      const green = v.some(x => x.green), big = v.some(x => x.big), kind = green && big ? "b" : green ? "g" : big ? "r" : null;
      const lead = v.reduce((a, b) => (b.pt > a.pt ? b : a));
      // 값은 그대로이고 크기·빨강만 달라졌으면 지금 채움(손으로 칠한 색일 수 있다)을 둔다
      const s = styles.variant(c?.s ?? tmpl, lead.pt, same ? null : kind ? styles.fillId(YEAR_FILLS[kind]) : 0, lead.red), open = `<c r="${colName(colOf.get(y))}${row.r}" s="${s}"`;
      const mixed = v.some(x => x.pt !== v[0].pt || x.red !== v[0].red);
      next.push([colOf.get(y), v.length === 1 ? `${open}><v>${now[0]}</v></c>`
        : !mixed ? `${open} t="inlineStr"><is><t>${now.join(", ")}</t></is></c>`
          : `${open} t="inlineStr"><is>${v.map((x, i) => `<r><rPr><sz val="${x.pt}"/><color rgb="${x.red ? "FFFF0000" : "FF000000"}"/><rFont val="${styles.fontName(s)}"/></rPr><t xml:space="preserve">${x.t}${i < v.length - 1 ? ", " : ""}</t></r>`).join("")}</is></c>`]);
    }
    if (!dirty) continue;
    let open = row.open.replace(/\s*\/>$/, ">").replace(/ spans="[^"]*"/, "");
    const ht = Math.min(409, Math.ceil(high + 2));
    if (high > baseHeight && ht > +(attr(open, "ht") ?? 0)) open = open.replace(/ (ht|customHeight)="[^"]*"/g, "").replace(/>$/, ` ht="${ht}" customHeight="1">`);
    out.push(body.slice(pos, row.start), open, next.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(""), "</row>");
    pos = row.end;
  }
  if (!out.length) return { info, xml: null };
  const nb = out.join("") + body.slice(pos);

  // 자체 점검: 다시 읽어 연도 칸의 값이 기초자료와 모두 같은지
  const inYear = new Set(colOf.values());
  const bucketRows = new Set([...bucketRow.values()].map(g => g.row.r));
  for (const row of scanRows(nb)) {
    if (!bucketRows.has(row.r)) continue;
    for (const [c, x] of Object.entries(cellsOf(row))) {
      const k = colNum(c) + "|" + row.r;
      if (inYear.has(colNum(c)) && partsOf(x).length && partsOf(x).join(", ") !== expect.get(k)) throw new Error(`자체 점검 실패('${name}' 시트): ${c}${row.r} 칸이 기초자료와 다릅니다 — 파일을 만들지 않았습니다`);
      expect.delete(k);
    }
  }
  if (expect.size) throw new Error(`자체 점검 실패('${name}' 시트): 빠진 칸 ${expect.size}개 — 파일을 만들지 않았습니다`);
  return { info, xml: head + nb + tail };
}

// ── zip: 바뀐 항목만 다시 압축하고 나머지는 압축된 바이트를 그대로 옮긴다.
// 통째로 풀었다 다시 묶으면(SheetJS CFB) 13MB 파일이 39MB·30초가 되고, 손대지 않은 시트의 바이트도 달라진다.
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put16 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; };
const put32 = (b, o, v) => { put16(b, o, v & 0xffff); put16(b, o + 2, v >>> 16); };
const CRC_T = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

function readZip(b) {
  let e = b.length - 22;
  const lo = Math.max(0, b.length - 65557); // 끝 기록 뒤에 주석이 붙을 수 있다
  while (e >= lo && u32(b, e) !== 0x06054b50) e--;
  if (e < lo) throw new Error(NOT_XLSX);
  const count = u16(b, e + 10), cdOff = u32(b, e + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new Error(UNSUPPORTED); // zip64
  const entries = [];
  for (let i = 0, p = cdOff; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error(NOT_XLSX);
    const nameLen = u16(b, p + 28), len = 46 + nameLen + u16(b, p + 30) + u16(b, p + 32);
    entries.push({ name: dec.decode(b.subarray(p + 46, p + 46 + nameLen)), flags: u16(b, p + 8), method: u16(b, p + 10), csize: u32(b, p + 20), off: u32(b, p + 42), cd: b.subarray(p, p + len) });
    p += len;
  }
  return { entries, cdOff, eocd: b.subarray(e) };
}
async function unzipText(b, en) {
  if (en.flags & 1) throw new Error(NOT_XLSX); // 암호
  const start = en.off + 30 + u16(b, en.off + 26) + u16(b, en.off + 28), raw = b.subarray(start, start + en.csize);
  if (en.method === 0) return dec.decode(raw);
  if (en.method !== 8) throw new Error(UNSUPPORTED);
  return dec.decode(await pipe(raw, new DecompressionStream("deflate-raw")));
}
// changed: Map<항목 이름, 새 글자>
async function writeZip(b, zip, changed) {
  const order = [...zip.entries].sort((x, y) => x.off - y.off);
  const out = [], newOff = new Map(), patch = new Map();
  let pos = 0;
  for (let i = 0; i < order.length; i++) {
    const en = order[i];
    newOff.set(en, pos);
    if (!changed.has(en.name)) { // 다음 항목 앞까지(뒤따르는 크기 기록 포함) 그대로
      const seg = b.subarray(en.off, i + 1 < order.length ? order[i + 1].off : zip.cdOff);
      out.push(seg); pos += seg.length;
      continue;
    }
    const raw = enc.encode(changed.get(en.name)), data = await pipe(raw, new CompressionStream("deflate-raw"));
    const name = en.cd.subarray(46, 46 + u16(en.cd, 28)), h = new Uint8Array(30 + name.length);
    const flags = en.flags & 0x800, crc = crc32(raw); // 이름이 UTF-8이라는 표시만 남긴다(크기를 뒤에 적는 방식은 쓰지 않는다)
    put32(h, 0, 0x04034b50); put16(h, 4, 20); put16(h, 6, flags); put16(h, 8, 8); h.set(en.cd.subarray(12, 16), 10);
    put32(h, 14, crc); put32(h, 18, data.length); put32(h, 22, raw.length); put16(h, 26, name.length); h.set(name, 30);
    out.push(h, data); pos += h.length + data.length;
    patch.set(en, { flags, crc, csize: data.length, usize: raw.length });
  }
  const cdStart = pos;
  for (const en of zip.entries) {
    const cd = en.cd.slice(), pt = patch.get(en);
    put32(cd, 42, newOff.get(en));
    if (pt) { put16(cd, 8, pt.flags); put16(cd, 10, 8); put32(cd, 16, pt.crc); put32(cd, 20, pt.csize); put32(cd, 24, pt.usize); }
    out.push(cd); pos += cd.length;
  }
  const eocd = zip.eocd.slice();
  put32(eocd, 12, pos - cdStart); put32(eocd, 16, cdStart);
  out.push(eocd); pos += eocd.length;
  const res = new Uint8Array(pos);
  let at = 0;
  for (const part of out) { res.set(part, at); at += part.length; }
  return res;
}

// bytes: 사용자가 고른 xlsx(Uint8Array). ledgerRows: 대장 행(myLedger.js의 LedgerRow).
// resizeFrom: 이 번호부터의 기존 행도 발주처사정율 크기·빨강을 다시 맞춘다. 안 주면 대장에서 앱으로 처음 들어온 행의 번호
// — 그 앞은 기준 파일(손으로 맞춘 판)이라 두고, 그 뒤는 손으로 붙여 넣은 행이 섞여도 이어 쓸 때마다 맞춘다.
// → { bytes(바뀐 것이 없으면 받은 것 그대로), report: { added, pns, sheets:[{name,added,bumped,firstRow,lastRow,skipped}], notReady, notComputable,
//   years: 년도별 두 시트 [{ name, added(넣은 값), removed(뺀 값), changed(바뀐 칸), newYears, undated(연도를 모르는 공고), outside(구간 밖 새 공고), blocked(손으로 쓴 글자가 있어 값을 못 넣은 칸), skipped }] } }
const firstAppSeq = rows => rows.reduce((m, r) => (r.source === "myres" && r.seq_no != null && (m == null || r.seq_no < m) ? r.seq_no : m), null);
export const appendLedgerRows = (bytes, ledgerRows, { resizeFrom = firstAppSeq(ledgerRows) } = {}) => appendTo(bytes, ledgerRows, YEARLY, resizeFrom);
// 군부대 엑셀: 국방전자조달 공고를 "군부대기초자료" 2행부터 최신순으로 끼우고 기존 행은 아래로 민다(사용자 요청 2026-12-16). 다시 맞출 번호대는 없다
export const appendMilitaryRows = (bytes, ledgerRows) => appendTo(bytes, ledgerRows, MILITARY, null);

async function appendTo(bytes, ledgerRows, { main: MAIN, sheets: SHEETS, opt, missing }, resizeFrom) {
  if (!bytes || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(NOT_XLSX); // 옛 xls·암호 걸린 파일은 zip이 아니다
  const zip = readZip(bytes);
  const text = name => { const en = zip.entries.find(x => x.name === name); return en ? unzipText(bytes, en) : null; };
  const [wb, rels, stylesXml] = await Promise.all([text("xl/workbook.xml"), text("xl/_rels/workbook.xml.rels"), text("xl/styles.xml")]);
  if (!wb || !rels || !stylesXml) throw new Error(NOT_XLSX);
  const sheetPath = name => {
    const tag = (wb.match(/<sheet\b[^>]*>/g) || []).find(t => unesc(attr(t, "name") ?? "") === name);
    const rel = tag && (rels.match(/<Relationship\b[^>]*>/g) || []).find(t => attr(t, "Id") === attr(tag, "r:id"));
    const target = rel && attr(rel, "Target");
    return target ? (target.startsWith("/") ? target.slice(1) : "xl/" + target) : null;
  };
  const sstXml = (await text("xl/sharedStrings.xml")) || "";
  const siXml = sstXml.match(/<si\/>|<si>[\s\S]*?<\/si>/g) || [];
  const sst = siXml.map(si => unesc([...si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(m => m[1]).join("")));
  const styles = openStyles(stylesXml);
  const tags = wb.match(/<sheet\b[^>]*>/g) || [], nameOf = t => unesc(attr(t, "name") ?? "");
  // byCols: 열을 끼울 때 — 행만 가리키는 이름(인쇄 제목 행 $1:$1)은 어긋나지 않으니 뺀다
  const isReferenced = async (name, byCols) => {
    const refRe = new RegExp(`'?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'?!`);
    const others = await Promise.all(tags.filter(t => nameOf(t) !== name).map(t => sheetPath(nameOf(t))).filter(Boolean).map(text));
    const book = byCols ? wb.replace(/<definedName\b[^>]*>[^<]*!\$\d+:\$\d+<\/definedName>/g, "") : wb;
    return [book, ...others].some(t => t && refRe.test(unesc(t)));
  };
  // 행을 밀었으면: 이 시트를 가리키는 이름·다른 시트 수식은 따라 밀지 못하니 거부하고, 계산 순서(calcChain)의 이 시트 칸 주소는 함께 민다
  const followShift = async (name, k) => {
    if (await isReferenced(name)) throw new Error(`'${name}' 시트를 다른 시트나 이름이 참조하고 있어 행을 밀 수 없습니다 — 파일을 만들지 않았습니다`);
    const cc = await text("xl/calcChain.xml"), id = attr(tags.find(t => nameOf(t) === name), "sheetId");
    if (!cc) return;
    let cur = null; // i가 없는 칸은 앞 칸과 같은 시트
    changed.set("xl/calcChain.xml", cc.replace(/<c\b([^>]*?)\/>/g, (m, a) => { cur = attr(a, "i") ?? cur; return cur === id ? m.replace(/\br="([A-Z]+)(\d+)"/, (x, c, d) => `r="${c}${+d >= 2 ? +d + k : d}"`) : m; }));
  };

  const sheets = [], changed = new Map();
  let main = null, mainXml = null;
  for (const name of SHEETS) {
    const path = sheetPath(name), xml = path && await text(path);
    if (!xml) {
      if (name === MAIN) throw new Error(missing);
      sheets.push({ name, added: 0, bumped: 0, firstRow: null, lastRow: null, skipped: "시트가 없습니다" });
      continue;
    }
    const res = appendToSheet(name, xml, sst, styles, ledgerRows, resizeFrom, opt);
    if (res.skipped) {
      if (name === MAIN) throw new Error(`'${MAIN}' 시트: ${res.skipped}`);
      sheets.push({ name, added: 0, bumped: 0, firstRow: null, lastRow: null, skipped: res.skipped });
      continue;
    }
    if (name === MAIN) { main = res; mainXml = res.xml ?? xml; }
    sheets.push(res.info);
    if (res.xml) changed.set(path, res.xml);
  }
  const items = yearItems(mainXml, sst, styles, opt), news = new Set(main.pns), years = [];
  const lastYear = ledgerRows.reduce((m, r) => Math.max(m, +(r.od_date || "").slice(0, 4) || 0), 0);
  for (const [col, name] of YEAR_SHEETS) {
    const path = sheetPath(name), xml = path && await text(path);
    if (!xml) { years.push({ name, added: 0, removed: 0, changed: 0, newYears: [], undated: [], outside: [], blocked: [], skipped: "시트가 없습니다" }); continue; }
    const res = await fillYearSheet(name, xml, items[col], { sst, siXml, styles, lastYear, isNew: pn => news.has(pn), isReferenced });
    years.push(res.info);
    if (res.xml) changed.set(path, res.xml);
  }
  const report = { added: main.info.added, pns: main.pns, sheets, years, notReady: main.notReady, notComputable: main.notComputable };
  if (!changed.size) return { bytes, report };
  if (opt.top && main.info.added) await followShift(MAIN, main.info.added);
  const stylesOut = styles.save();
  if (stylesOut) changed.set("xl/styles.xml", stylesOut);
  return { bytes: await writeZip(bytes, zip, changed), report };
}
