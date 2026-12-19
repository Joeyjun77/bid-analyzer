// 테스트용 가짜 "년도별_나라장터자료" xlsx — 실제 자료를 저장소에 넣지 않으려고 테스트 안에서 만든다.
// 읽는 쪽(readSheet 등)은 src/lib/ledgerXlsx.js와 따로 짠 해석기다(같은 버그를 공유하지 않게).
import { CFB } from "xlsx/xlsx.mjs";
import { SEED_HEADER } from "../../src/lib/myLedger.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const COLS = "ABCDEFGHIJKLMNOPQRSTUVWXY".split("");
const PTS = [14, 8, 16]; // 글꼴 0·1·2. 칸 서식 번호 = 글꼴번호*2 + (채움 있으면 1)
const xfOf = (pt, fill) => PTS.indexOf(pt) * 2 + (fill ? 1 : 0);
export const XF_YELLOW = 1, XF_BLUE = 6, XF_ORANGE = 7; // 14pt + 노랑(채움 2)·파랑(채움 3)·주황(채움 4). 행의 kXf·lXf 등으로 고른다
export const XF_ODD = 8; // 14pt, 숫자 형식 4(#,##0.00)·가운데 정렬 — 한 행만 다른 예외 서식
export const XF_COMMA = 9; // 14pt, 사용자 파일의 예비기초금액 형식 "#,###"(사용자 정의 177번)
export const XF_YEAR = 10; // 14pt, 년도별 시트의 값 칸: "0.0000"·가운데·줄 바꿈
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

const STYLES = XMLH + `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="177" formatCode="#,###"/><numFmt numFmtId="178" formatCode="0.0000"/></numFmts><fonts count="3">` +
  PTS.map(pt => `<font><sz val="${pt}"/><color theme="1"/><name val="맑은 고딕"/><family val="2"/></font>`).join("") +
  `</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill>` +
  ["FFDCE6F2", "FFFDEADB"].map(c => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`).join("") + `</fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">` +
  PTS.flatMap((_, f) => [0, 2].map(fill => `<xf numFmtId="0" fontId="${f}" fillId="${fill}" borderId="0" xfId="0" applyFont="1"${fill ? ' applyFill="1"' : ""}/>`)).join("") +
  [3, 4].map(fill => `<xf numFmtId="0" fontId="0" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`).join("") +
  `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="177" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="178" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="표준" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// rows: [{ seq, pn, k, l, kPt = 14, lPt = 14, fill = 0, pnm(공고명), ag(발주처), od(개찰일 글자), ba(예비기초금액), kXf·lXf·cXf·dXf·fXf·gXf·xXf(서식 번호를 직접) }]
// sheetName: 첫 시트 이름(군부대 엑셀은 "군부대기초자료"), cf: X열 조건부 서식, calcChain: K칸 계산 순서 파일, crossRef: "분석" 시트에 첫 시트를 참조하는 수식, definedName: 이름 정의 XML
// year: 년도별 두 시트 { heads: [2026, 2025], steps: [100.472, …](A열), cells: { 시트 이름: { "B100.472": 값 또는 글자 } }, cols: 더할 열 너비 XML, tail: sheetData 뒤에 넣을 XML }. 값 칸은 XF_YEAR
export const YEAR_SHEETS = ["1등투찰율_년도별", "발주처사정율_년도별"];
export function makeFakeXlsx({ rows, blankTail = 3, tailNote = false, sheet2 = true, header = SEED_HEADER, mergeTail = false, sheetName = "기초자료", cf = false, calcChain = false, crossRef = false, year = null, definedName = null }) {
  const sst = [];
  const si = s => { let i = sst.indexOf(s); if (i < 0) i = sst.push(s) - 1; return i; };
  const sheetXml = () => {
    const out = [`<row r="1" spans="1:25">` + header.map((h, i) => (h === "" ? "" : `<c r="${COLS[i]}1" s="0" t="s"><v>${si(h)}</v></c>`)).join("") + `</row>`];
    let n = 1;
    for (const r of rows) {
      n++;
      const base = xfOf(14, r.fill);
      out.push(`<row r="${n}" spans="1:25" ht="20.25" customHeight="1"${r.hidden ? ' hidden="1"' : ""}>` + COLS.map(c =>
        c === "A" ? `<c r="A${n}" s="${base}"><v>${r.seq}</v></c>`
          : c === "B" ? `<c r="B${n}" s="${base}" t="s"><v>${si(r.pn)}</v></c>`
            : c === "C" && r.pnm ? `<c r="C${n}" s="${r.cXf ?? base}" t="s"><v>${si(r.pnm)}</v></c>`
            : c === "D" && r.ag ? `<c r="D${n}" s="${r.dXf ?? base}" t="s"><v>${si(r.ag)}</v></c>`
            : c === "F" && r.od ? `<c r="F${n}" s="${r.fXf ?? base}" t="s"><v>${si(r.od)}</v></c>`
            : c === "G" && r.ba != null ? `<c r="G${n}" s="${r.gXf ?? base}"><v>${r.ba}</v></c>`
            : c === "K" ? `<c r="K${n}" s="${r.kXf ?? xfOf(r.kPt ?? 14, r.fill)}"><f>(((S${n}-H${n})/P${n}%+H${n})/G${n})*100</f><v>${r.k}</v></c>`
              : c === "L" && r.l != null ? `<c r="L${n}" s="${r.lXf ?? xfOf(r.lPt ?? 14, r.fill)}"><v>${r.l}</v></c>`
                : `<c r="${c}${n}" s="${c === "X" ? r.xXf ?? base : base}"/>`).join("") + `</row>`);
    }
    if (tailNote) { n++; out.push(`<row r="${n}" spans="1:25"><c r="C${n}" s="0" t="inlineStr"><is><t>메모</t></is></c></row>`); }
    const lastValue = n;
    for (let i = 0; i < blankTail; i++) { n++; out.push(`<row r="${n}" spans="1:25">` + COLS.map(c => `<c r="${c}${n}" s="0"/>`).join("") + `</row>`); }
    return XMLH + `<worksheet ${NS}><dimension ref="A1:Y${n}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16.5"/>` +
      `<cols><col min="1" max="25" width="12" customWidth="1"/></cols><sheetData>${out.join("")}</sheetData><autoFilter ref="L1:L${lastValue}"/>` +
      (mergeTail ? `<mergeCells count="1"><mergeCell ref="A${lastValue + 1}:B${lastValue + 1}"/></mergeCells>` : "") +
      (cf ? `<conditionalFormatting sqref="X3:X1048576 X1:X2"><cfRule type="duplicateValues" dxfId="0" priority="1"/></conditionalFormatting>` : "") +
      `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
  };
  const yearXml = name => {
    const last = COLS[year.heads.length], at = year.cells?.[name] ?? {};
    return XMLH + `<worksheet ${NS}><dimension ref="A1:${last}${year.steps.length + 1}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14.5"/><cols><col min="1" max="1" width="9"/><col min="2" max="${year.heads.length + 1}" width="24" customWidth="1"/>${year.cols ?? ""}</cols><sheetData>` +
      `<row r="1" spans="1:3">${year.heads.map((y, i) => `<c r="${COLS[i + 1]}1" s="2"><v>${y}</v></c>`).join("")}</row>` +
      year.steps.map((u, i) => `<row r="${i + 2}"><c r="A${i + 2}" s="0"><v>${u}</v></c>` + COLS.slice(1).map(c => { const v = at[c + u]; return v == null ? "" : typeof v === "number" ? `<c r="${c}${i + 2}" s="${XF_YEAR}"><v>${v}</v></c>` : `<c r="${c}${i + 2}" s="${XF_YEAR}" t="s"><v>${si(v)}</v></c>`; }).join("") + `</row>`).join("") +
      `</sheetData>${year.tail ?? ""}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
  };
  const names = [sheetName, ...(year ? YEAR_SHEETS : []), ...(sheet2 ? ["발주처사정율정리"] : []), "분석"];
  const sheets = names.map(nm => nm === "분석"
    ? XMLH + `<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>손대지 않는 시트</t></is></c><c r="B1">${crossRef ? `<f>${crossRef === true ? sheetName + "!A2" : crossRef}</f>` : ""}<v>42</v></c></row></sheetData></worksheet>`
    : YEAR_SHEETS.includes(nm) ? yearXml(nm) : sheetXml());
  const files = {
    "[Content_Types].xml": XMLH + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    "_rels/.rels": XMLH + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": XMLH + `<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
      names.map((nm, i) => `<sheet name="${nm}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + `</sheets>${definedName ? `<definedNames>${definedName}</definedNames>` : ""}</workbook>`,
    "xl/_rels/workbook.xml.rels": XMLH + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId91" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    "xl/sharedStrings.xml": XMLH + `<sst ${NS} count="${sst.length}" uniqueCount="${sst.length}">` + sst.map(s => `<si><t>${esc(s)}</t><rPh sb="0" eb="1"><t>후리가나</t></rPh></si>`).join("") + `</sst>`,
  };
  sheets.forEach((x, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = x; });
  if (calcChain) {
    files["xl/calcChain.xml"] = XMLH + `<calcChain ${NS}>` + rows.map((_, i) => `<c r="K${i + 2}"${i ? "" : ' i="1"'}/>`).join("") + `</calcChain>`;
    files["xl/_rels/workbook.xml.rels"] = files["xl/_rels/workbook.xml.rels"].replace("</Relationships>", `<Relationship Id="rId92" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>`);
    files["[Content_Types].xml"] = files["[Content_Types].xml"].replace("</Types>", `<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>`);
  }
  const cfb = CFB.utils.cfb_new();
  for (const [p, text] of Object.entries(files)) CFB.utils.cfb_add(cfb, "/" + p, enc.encode(text));
  return new Uint8Array(CFB.write(cfb, { fileType: "zip", type: "array", compression: true }));
}

const open = bytes => CFB.read(bytes, { type: "array" });
const root = cfb => cfb.FullPaths[0];
const textIn = (cfb, path) => dec.decode(cfb.FileIndex[cfb.FullPaths.indexOf(root(cfb) + path)].content);
export const entryNames = bytes => { const c = open(bytes); return c.FullPaths.map(p => p.slice(root(c).length)).filter(p => p && !p.endsWith("/") && !p.includes("Sh33tJ5")).sort(); };
export const entryText = (bytes, path) => textIn(open(bytes), path);

function sheetPath(cfb, name) {
  const wb = textIn(cfb, "xl/workbook.xml");
  const i = [...wb.matchAll(/<sheet name="([^"]*)"/g)].findIndex(m => m[1] === name);
  if (i < 0) throw new Error("시트 없음: " + name);
  return `xl/worksheets/sheet${i + 1}.xml`;
}
export const sheetFile = (bytes, name) => sheetPath(open(bytes), name);

// Map<행번호, { [열]: { v, f, t, s } }> — v는 풀어낸 값(공유 글자·인라인 글자는 글자, 숫자는 숫자)
export function readSheet(bytes, name) {
  const cfb = open(bytes);
  const sst = [...textIn(cfb, "xl/sharedStrings.xml").matchAll(/<si><t>([^<]*)<\/t>/g)].map(m => unesc(m[1]));
  const xml = textIn(cfb, sheetPath(cfb, name));
  const out = new Map();
  for (const row of xml.split("<row ").slice(1)) {
    const r = +row.match(/^r="(\d+)"/)[1], cells = {};
    for (const part of row.slice(row.indexOf(">") + 1).split("<c ").slice(1)) {
      const col = part.match(/^r="([A-Z]+)/)[1], tag = part.slice(0, part.indexOf(">"));
      const s = (tag.match(/ s="(\d+)"/) || [])[1], t = (tag.match(/ t="(\w+)"/) || [])[1];
      const f = (part.match(/<f>([^<]*)<\/f>/) || [])[1], rawV = (part.match(/<v>([^<]*)<\/v>/) || [])[1], is = [...part.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(m => m[1]).join("");
      const v = t === "s" ? sst[+rawV] : t === "inlineStr" ? unesc(is) : rawV == null ? undefined : +rawV;
      cells[col] = { v, f, t, s: s == null ? undefined : +s };
    }
    out.set(r, cells);
  }
  return out;
}

function styleTables(bytes) {
  const xml = entryText(bytes, "xl/styles.xml");
  const fonts = xml.match(/<fonts[^>]*>([\s\S]*?)<\/fonts>/)[1].match(/<font>[\s\S]*?<\/font>/g);
  const fills = xml.match(/<fills[^>]*>([\s\S]*?)<\/fills>/)[1].match(/<fill>[\s\S]*?<\/fill>/g);
  const xfs = xml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].match(/<xf [^>]*\/>|<xf [^>]*>[\s\S]*?<\/xf>/g);
  return { xml, fonts, fills, xfs };
}
export const ptOf = (bytes, s) => { const { fonts, xfs } = styleTables(bytes); return +fonts[+xfs[s].match(/fontId="(\d+)"/)[1]].match(/<sz val="([\d.]+)"/)[1]; };
export const numFmtOf = (bytes, s) => +styleTables(bytes).xfs[s].match(/numFmtId="(\d+)"/)[1];
export const fillOf = (bytes, s) => +styleTables(bytes).xfs[s].match(/fillId="(\d+)"/)[1];
export const styleCounts = bytes => { const { xml, fonts, xfs } = styleTables(bytes); return { fonts: fonts.length, xfs: xfs.length, fontsAttr: +xml.match(/<fonts count="(\d+)"/)[1], xfsAttr: +xml.match(/<cellXfs count="(\d+)"/)[1] }; };
// 채움색·글자색을 색 이름으로: "FFDCE6F2" 같은 rgb, 없으면 null / 테마 색은 "theme1"
export const fillRgbOf = (bytes, s) => { const { fills, xfs } = styleTables(bytes); return (fills[+xfs[s].match(/fillId="(\d+)"/)[1]].match(/<fgColor rgb="(\w+)"/) || [])[1] ?? null; };
export const fontColorOf = (bytes, s) => { const { fonts, xfs } = styleTables(bytes); const c = fonts[+xfs[s].match(/fontId="(\d+)"/)[1]].match(/<color (rgb|theme)="(\w+)"/); return c ? (c[1] === "rgb" ? c[2] : "theme" + c[2]) : null; };
