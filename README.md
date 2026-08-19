# feedback-widget-sdk

호스트 페이지에 `<script>` 한 줄로 붙는 피드백 위젯. React 앱을 Shadow DOM 안에 격리해
커스텀 엘리먼트로 배포한다.

```html
<script type="module" src="https://example.com/feedback-widget.js"></script>
<feedback-widget></feedback-widget>
```

```bash
npm install
npm run dev     # 호스트 페이지 시뮬레이션 — 이동·제거·재부착을 직접 눌러볼 수 있다
npm run test    # 7개 테스트
npm run build   # 번들 + 타입 선언 + 크기 검사
```

## 왜 만들었나

임베더블 위젯은 일반 SPA와 제약이 다르다. **내 페이지가 아니라 남의 페이지에서 돌아간다.**
그래서 평소엔 문제되지 않던 것들이 전부 문제가 된다.

- 호스트의 CSS가 위젯을 덮치고, 위젯의 CSS가 호스트를 오염시킨다
- 호스트가 DOM을 재배치하면 커스텀 엘리먼트의 생명주기가 예상 밖으로 돈다
- 번들 크기가 곧 **남의 사이트 성능**이다
- 위젯이 남긴 전역 부작용은 호스트가 새로고침하기 전까지 사라지지 않는다

이 저장소는 그 문제들을 실제로 재현하고, 각각에 대한 방어를 테스트로 고정한 것이다.

## 다루는 문제

### 1. 이중 마운트 — 호스트가 엘리먼트를 옮기면 React 루트가 두 개가 된다

DOM에서 엘리먼트를 옮기면 `disconnectedCallback` → `connectedCallback` 이 연달아 호출된다.
`connectedCallback` 에서 무심코 `createRoot()` 를 호출하면 **독립적인 React 루트가 두 개
생기고**, 컴포넌트가 두 번 마운트되어 초기화 API가 중복 호출된다.

```ts
connectedCallback() {
  // 루트를 이미 들고 있다면 그건 재연결이지 새 마운트가 아니다.
  if (this.#root) return;
  this.#root = createRoot(this.#container);
  ...
}
```

**방어를 인스턴스 단위로 두는 것이 핵심이다.** 모듈 레벨 전역 변수나 `sessionStorage` 로
막으면 페이지의 **두 번째 위젯이 통째로 차단**된다. 이 저장소에는 그걸 잡는 테스트가 있다
(`한 페이지에 위젯이 여러 개 있으면 각각 마운트된다`). 전역 잠금으로 바꿔보면 그 테스트를
포함해 세 개가 깨진다 — 전역 상태는 테스트 사이에서도 새기 때문이다.

### 2. 이동과 진짜 제거의 구분

`disconnectedCallback` 에서 곧바로 `unmount()` 하면 **단순 이동에도 위젯이 파괴된다.**
그렇다고 아무것도 안 하면 제거된 위젯의 React 루트가 그대로 남아 메모리가 샌다.

```ts
disconnectedCallback() {
  // 이동이라면 이 마이크로태스크가 도는 시점에 이미 다시 연결되어 있다.
  queueMicrotask(() => {
    if (this.isConnected) return;
    this.#root?.unmount();
    this.#root = null;   // 다시 붙으면 정상적으로 새로 마운트된다
  });
}
```

마지막 줄이 없으면 "제거했다가 다시 붙였는데 위젯이 안 뜨는" 상태가 된다. 중복 방지가
정상 경로까지 막는 전형적인 사고이므로 테스트로 고정했다.

### 3. 번들 크기 — Vite lib 모드의 전제가 위젯과 어긋난다

Vite의 lib 모드는 *"소비자가 이 라이브러리를 다시 번들링한다"* 고 가정해서
`process.env.NODE_ENV` 를 그대로 남긴다. 하지만 이 위젯은 `<script>` 로 직접 로드되는
**최종 산출물**이다. 치환하지 않으면 두 가지가 동시에 터진다.

1. 브라우저에는 `process` 가 없어 런타임 `ReferenceError`
2. React 개발 빌드가 통째로 포함되어 번들이 부풀어 오름

| | gzip |
|---|---|
| 치환 전 | 208.7 kB |
| 치환 후 | **71.6 kB** |

`npm run build` 는 매번 [`scripts/check-bundle-size.mjs`](scripts/check-bundle-size.mjs) 를
돌려 상한(80 kB)과 아래 항목을 강제한다.

- 번들에 `process.env.NODE_ENV` 가 남아 있지 않은지
- `package.json` 의 `types` 가 가리키는 `dist/index.d.ts` 가 실제로 나왔는지
  (`tsc` 와 `vite build` 의 순서가 어긋나면 `emptyOutDir` 가 선언 파일을 지우는데,
  **빌드는 그대로 성공한다** — 소비자 쪽에서야 타입이 없다는 걸 알게 된다)
- 테스트 유틸·데모의 선언 파일이 배포물에 새지 않았는지

빌드 최적화가 테스트 환경을 깨뜨린 적도 있다. `mode === "development" ? ... : "production"`
으로 판정하면 vitest(`mode="test"`)까지 프로덕션 빌드를 쓰게 되어 `React.act` 가 사라진다.
프로덕션으로 좁혀 판정해야 한다.

## 테스트

```bash
npm run test:run
```

| 테스트 | 지키는 것 |
|---|---|
| shadow root 안에 위젯을 렌더한다 | 기본 마운트 |
| 마운트를 마치면 ready 이벤트를 한 번 발생시킨다 | 호스트가 관찰할 수 있는 신호 |
| 다른 부모로 옮겨도 한 번만 마운트된다 | 이중 마운트 방어 |
| 위젯이 여러 개면 각각 마운트된다 | 방어가 정상 경로를 막지 않음 |
| 완전히 제거되면 React 루트를 정리한다 | 메모리 누수 방지 |
| 제거된 뒤 다시 붙으면 새로 마운트된다 | 방어가 복구 경로를 막지 않음 |
| 엔트리를 불러오면 태그가 등록된다 | 스크립트 한 줄 설치 |

## 라이선스

MIT
