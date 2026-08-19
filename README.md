# feedback-widget-sdk

호스트 페이지에 `<script>` 한 줄로 붙는 피드백 위젯. React 앱을 Shadow DOM 안에 격리해
커스텀 엘리먼트로 배포한다.

```html
<script type="module" src="https://example.com/feedback-widget.js"></script>
<feedback-widget></feedback-widget>

<script type="module">
  // 엔드포인트도 인증도 호스트가 쥔다. 위젯은 아무것도 모른다.
  const widget = document.querySelector("feedback-widget");
  widget.onSubmitFeedback = async ({ message }, { signal }) => {
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
      signal, // 호스트가 위젯을 걷어내면 요청이 취소된다
    });
  };
</script>
```

```bash
npm install
npm run dev        # 호스트 페이지 시뮬레이션 — 이동·제거·재부착·전송취소를 직접 눌러볼 수 있다
npm run test       # 21개 테스트
npm run typecheck  # 테스트·데모까지 포함해 타입 검사
npm run build      # 번들 + 타입 선언 + 배포 위생 검사
```

## 글

이 저장소가 다루는 문제를 배경부터 풀어 쓴 글이다.

- [React 앱을 Shadow DOM 안에 넣을 때 부서지는 것들](docs/react-in-shadow-dom.md)
  — 스타일이 양방향으로 차단되는 문제, 포탈이 갈 곳이 없는 문제, 호스트 전역이 격리되지 않는 문제
- [Web Component가 두 번 마운트될 때 React 루트도 두 개가 된다](docs/double-mount.md)
  — 증상을 막는 방어가 정상 사용자를 차단한 사고, 그리고 원인 지점에서 12줄로 끝난 해결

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

### 3. 모달을 어디에 렌더할 것인가

Shadow DOM 안에서 모달은 양쪽 다 문제가 된다.

- **위젯 컨테이너 안에 그대로 두면** 호스트나 위젯 자신의 `overflow`·`transform` 이 만든
  스택 컨텍스트에 갇혀 잘린다
- **`document.body` 로 빼면** shadow root 안의 스타일이 닿지 않아 스타일 없는 모달이 뜬다

그래서 **shadow root 안에, 컨테이너 밖에** 포탈 레이어를 따로 둔다. 컨테이너보다 뒤에
붙이면 `z-index` 없이도 위에 그려진다.

```
shadow-root
├── <style>          위젯 스타일 (호스트 CSS 가 닿지 못하는 자리)
├── <div>            React 루트
└── <div id=portal-root>   모달이 여기로 간다
```

### 4. 호스트 페이지를 오염시키지 않기

모달이 배경 스크롤을 잠그는 건 **남의 `body` 를 건드리는 일**이다. 모달이 열린 상태에서
호스트가 위젯을 걷어내면, 정리가 없을 경우 **위젯은 사라졌는데 호스트 페이지 스크롤만
죽은 채로 남는다.** 일반 SPA라면 새로고침으로 끝나지만 임베드 위젯은 남의 페이지를
망가뜨린 것이다.

정리를 effect cleanup 에 두면 모달을 닫을 때뿐 아니라 **위젯이 통째로 언마운트될 때도**
실행된다. 잠그기 전 값을 저장했다가 그대로 되돌린다 — 호스트가 이미 지정해 둔 값이
있을 수 있기 때문이다.

### 5. 전송의 주인은 호스트다

위젯이 엔드포인트를 알면 안 된다. 인증 토큰도, 헤더도, 재시도 정책도 호스트의 것이다.
그래서 위젯은 **핸들러를 받기만 한다.**

```ts
widget.onSubmitFeedback = async ({ message }, { signal }) => { ... };
```

프로퍼티로 둔 이유는 **마운트 이후에 등록해도 동작해야** 하기 때문이다. 위젯은 호출
시점에 읽으므로 호스트가 언제 등록하든 상관없다.

**타입이 캐스팅 없이 나와야 한다.** `HTMLElementTagNameMap` 과 `HTMLElementEventMap` 을
확장하면 호스트는 `as any` 도 타입 단정도 쓰지 않는다.

```ts
const widget = document.createElement("feedback-widget"); // FeedbackWidgetElement
widget.addEventListener("feedback-widget:ready", ...);    // 이벤트도 좁혀진다
```

[`src/typing.check.ts`](src/typing.check.ts) 는 실행되지 않는 파일이다. 호스트가 캐스팅 없이
위젯을 쓸 수 있다는 걸 **타입체커로 증명**하는 용도이고, `npm run typecheck` 가 검사한다.

세 가지가 더 걸려 있다.

- **취소 전파** — 호스트는 언제든 위젯을 걷어낼 수 있다(라우팅, 레이아웃 교체). 전송 중이었다면
  위젯은 사라졌는데 요청만 계속 날아간다. 언마운트 시 `AbortController` 를 끊어 호스트가
  정리할 기회를 준다.
- **중복 전송** — 보내기를 두 번 누르면 의견이 두 번 등록된다. 전송 중에는 잠근다.
- **실패 시 입력 보존** — 실패했을 때 사용자가 쓴 글을 날리면 최악이다. 다시 쓰라고 요구하는
  위젯은 두 번 쓰이지 않는다. 오류만 알리고 입력은 그대로 둔다.

### 6. 번들 크기 — Vite lib 모드의 전제가 위젯과 어긋난다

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

CSS 는 별도 파일 없이 JS 번들에 인라인된다. 호스트가 스타일시트를 따로 불러올 필요가
없어야 `<script>` 한 줄 설치가 성립한다.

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
| shadow root 안에 위젯 스타일을 주입한다 | 스타일 격리 |
| 트리거를 누르면 폼이 열린다 | 기본 동작 |
| 모달은 포탈 레이어에 렌더된다 | 스택 컨텍스트 회피 |
| 모달이 shadow root 밖으로 새지 않는다 | 스타일 유지 |
| 모달이 열리면 배경 스크롤을 잠근다 | 모달 UX |
| 모달을 닫으면 호스트 스크롤을 원래대로 되돌린다 | 호스트가 지정한 값 보존 |
| 모달이 열린 채 제거돼도 잠금이 남지 않는다 | **호스트 오염 방지** |
| 전송하면 호스트가 등록한 핸들러를 호출한다 | 전송 인터페이스 |
| 공백만 입력하면 전송하지 않는다 | 유효성 |
| 전송 중에는 다시 눌러도 중복 전송되지 않는다 | 중복 전송 방지 |
| 전송 중 위젯이 제거되면 전송을 취소한다 | **취소 전파** |
| 성공하면 감사 메시지를 보여준다 | 성공 경로 |
| 실패하면 오류를 알리고 입력을 잃지 않는다 | **입력 보존** |
| 전송을 마친 뒤 다시 열면 처음 상태로 돌아간다 | 상태 초기화 |

`vitest` 는 기본적으로 CSS 처리를 끄기 때문에(`css: false`) `?inline` 임포트가 빈
문자열로 들어온다. 스타일 주입을 테스트로 검증하려면 `css: true` 가 필요하다.

## 라이선스

MIT
