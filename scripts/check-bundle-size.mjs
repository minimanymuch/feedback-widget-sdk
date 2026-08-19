// 위젯은 남의 페이지에 로드된다. 번들 크기는 곧 호스트 사이트의 성능이므로
// 빌드마다 상한을 강제한다. 상한을 올리려면 왜 필요한지 커밋 메시지에 남길 것.
import { gzipSync } from "node:zlib";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BUNDLE = new URL("../dist/feedback-widget.js", import.meta.url);
const MAX_GZIP_KB = 80;

const raw = readFileSync(BUNDLE);
const rawKb = statSync(BUNDLE).size / 1024;
const gzipKb = gzipSync(raw).length / 1024;

const leaked = raw.includes("process.env.NODE_ENV");

console.log(`  raw   ${rawKb.toFixed(1)} kB`);
console.log(`  gzip  ${gzipKb.toFixed(1)} kB  (상한 ${MAX_GZIP_KB} kB)`);

const problems = [];
if (gzipKb > MAX_GZIP_KB) {
  problems.push(`gzip ${gzipKb.toFixed(1)} kB > 상한 ${MAX_GZIP_KB} kB`);
}
// package.json 의 "types" 가 가리키는 파일이 실제로 나왔는지 확인한다.
// tsc 와 vite build 의 순서가 어긋나면 emptyOutDir 가 선언 파일을 지워버리는데,
// 그래도 빌드는 성공해서 소비자 쪽에서야 타입이 없다는 걸 알게 된다.
const TYPES = new URL("../dist/index.d.ts", import.meta.url);
if (!existsSync(TYPES)) {
  problems.push(
    'dist/index.d.ts 가 없다 — package.json 의 "types" 가 존재하지 않는 파일을 가리킨다',
  );
}

// 테스트 유틸·데모는 배포물이 아니다. 선언 파일이 새어 나가면 소비자에게
// 테스트 헬퍼가 공개 API 처럼 보인다.
const distDir = fileURLToPath(new URL("../dist", import.meta.url));
const leakedFiles = readdirSync(distDir).filter(
  (f) => /\.(test|check)\.d\.ts$/.test(f) || f === "demo.d.ts" || f === "testing.d.ts",
);
if (leakedFiles.length > 0) {
  problems.push(`배포물이 아닌 파일이 dist 에 있다: ${leakedFiles.join(", ")}`);
}

if (leaked) {
  problems.push(
    "번들에 process.env.NODE_ENV 가 남아 있다 — 브라우저에는 process 가 없어 런타임 에러가 나고, React 개발 빌드가 포함된다",
  );
}

if (problems.length > 0) {
  console.error("\n✗ 번들 검사 실패");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("✓ 번들 검사 통과");
