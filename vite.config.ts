import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [react()],

  // Vite 의 lib 모드는 "소비자가 이 라이브러리를 다시 번들링한다"고 가정해서
  // process.env.NODE_ENV 를 그대로 남긴다. 하지만 이 위젯은 <script> 로 직접
  // 로드되는 최종 산출물이다. 치환하지 않으면 두 가지가 동시에 터진다.
  //   1. 브라우저에는 process 가 없어 런타임 ReferenceError
  //   2. React 개발 빌드가 통째로 포함되어 번들이 2.5배로 불어남
  // 주의: vitest 는 mode="test" 로 돈다. "development 가 아니면 production" 으로
  // 치환하면 테스트까지 React 프로덕션 빌드를 쓰게 되어 React.act 가 사라진다.
  // 프로덕션으로 좁혀서 판정한다.
  define: {
    "process.env.NODE_ENV": JSON.stringify(
      mode === "production" ? "production" : "development",
    ),
  },

  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      name: "FeedbackWidget",
      fileName: () => "feedback-widget.js",
      formats: ["es"],
    },
    // 호스트가 React 를 쓰는지 알 수 없으므로 externals 없이 전부 번들에 넣는다.
    cssCodeSplit: false,
    emptyOutDir: true,
  },

  test: {
    environment: "jsdom",
    // 기본값(false)이면 ?inline CSS 가 빈 문자열로 들어와
    // "스타일이 shadow root 에 주입됐는지" 를 검증할 수 없다.
    css: true,
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
}));
