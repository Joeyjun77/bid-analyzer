// 스냅샷(prediction_snapshot·strategy_log)은 결과가 아직 없는(pending) 예측만 다시 기록한다.
// 전부 넘기면 업로드 1회에 RPC가 예측 수만큼 나가고(2026-12-15: 11,117건), 결과가 나온 예측의 추천값·예상 승률이 지금 기준으로 덮인다.
// App.jsx 인라인 식이라 소스 단언으로 고정한다.
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
let bad = 0;
const eq = (got, exp, msg) => { if (got !== exp) { console.error(`XX ${msg}: got ${got} expect ${exp}`); bad++; } };

const calls = src.match(/sbRecordSnapshots\([^;\n]*/g) || [];
eq(calls.length, 2, "스냅샷 기록 호출은 드롭존·입찰서류함 두 곳");
eq(calls.filter(c => /\.filter\(p=>p\.match_status==="pending"\)\.map\(p=>p\.id\)/.test(c)).length, calls.length, "두 곳 모두 pending 예측만 넘김");

console.log(bad === 0 ? "OK snapshotTargets" : `FAIL ${bad}`);
process.exit(bad === 0 ? 0 : 1);
