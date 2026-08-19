# React 앱을 Shadow DOM 안에 넣을 때 부서지는 것들

임베드 위젯을 만든다는 건 **내 페이지가 아닌 곳에서 돌아가는 코드를 쓴다**는 뜻이다. 호스트가
어떤 CSS 프레임워크를 쓰는지, 어떤 전역 스타일을 걸어뒀는지, DOM을 언제 재배치하는지 알 수
없다. 그래서 평소 SPA에서는 신경 쓸 일이 없던 것들이 전부 문제가 된다.

Shadow DOM은 그 문제의 절반을 해결한다. 그런데 나머지 절반은 **Shadow DOM 때문에 새로 생긴
문제**다. 이 글은 그 셋을 다룬다.

이 글의 모든 코드는 [feedback-widget-sdk](https://github.com/minimanymuch/feedback-widget-sdk)에
있고, 각 주장은 테스트로 고정돼 있다.

---

## 준비: 위젯은 왜 커스텀 엘리먼트인가

설치가 `<script>` 한 줄이어야 한다는 제약에서 출발한다.

```html
<script type="module" src="https://example.com/feedback-widget.js"></script>
<feedback-widget></feedback-widget>
```

호스트가 React를 쓰는지, Vue를 쓰는지, 아무것도 안 쓰는지 모른다. 그러니 위젯을 React 컴포넌트로
배포할 수 없다. **브라우저가 이해하는 단위**로 내보내야 하고, 그게 커스텀 엘리먼트다.

```ts
class FeedbackWidgetElement extends HTMLElement {
  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    // ...
  }
}

customElements.define("feedback-widget", FeedbackWidgetElement);
```

`attachShadow` 가 만드는 shadow root는 **스타일과 DOM 질의의 경계**다. 바깥의 CSS 선택자가 안으로
들어오지 못하고, `document.querySelector` 로 안을 뒤질 수도 없다. 이게 격리의 핵심이다.

---

## ① 스타일은 양방향으로 차단된다

Shadow DOM을 쓰는 이유가 "호스트 CSS가 위젯을 망치지 않게" 하는 것이다. 실제로 잘 막힌다.

```css
/* 호스트 페이지가 이렇게 걸어둬도 */
button {
  background: crimson !important;
  font-size: 2rem !important;
  border: 5px dashed lime !important;
}
```

shadow root 안의 `<button>` 은 이 규칙을 받지 않는다. `!important` 도 소용없다. 선택자가 경계를
넘지 못하기 때문이다.

**그런데 여기서 대부분이 걸린다: 내 스타일도 못 들어간다.**

```html
<!-- 이 link 는 shadow root 안에 닿지 않는다 -->
<link rel="stylesheet" href="/widget.css" />
```

위젯 CSS를 문서에 넣어봐야 아무 일도 일어나지 않는다. 스타일을 **shadow root 안에 직접** 넣어야
한다. Vite에서는 `?inline` 임포트로 CSS를 문자열로 받을 수 있다.

```ts
import widgetCss from "./widget.css?inline";

constructor() {
  super();
  const shadow = this.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = widgetCss;
  shadow.appendChild(style);
  // ...
}
```

### 순서가 중요하다

`<style>` 을 컨텐츠 컨테이너보다 **먼저** append해야 한다. 나중에 붙이면 첫 페인트에 스타일 없는
화면이 한 프레임 스칠 수 있다. 사용자에게는 깜빡임으로 보인다.

### `:host` 로 바깥쪽을 리셋한다

shadow root 안은 격리되지만, **커스텀 엘리먼트 자신은 호스트 문서의 요소**다. 즉
`feedback-widget { ... }` 규칙은 호스트가 걸 수 있고, `font-family` 같은 상속되는 속성은
경계를 넘어 안으로 흘러든다.

```css
:host {
  all: initial;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}
```

`all: initial` 로 상속을 끊고 필요한 것만 다시 세운다. 이걸 안 하면 호스트의 `line-height` 나
`font-family` 가 위젯 안에서 그대로 살아난다.

### 테스트로 고정하기

jsdom은 CSS 캐스케이드를 계산하지 않으므로 "격리가 실제로 되는지"는 단위 테스트로 증명할 수
없다. 대신 **주입 자체**는 검증할 수 있다.

```ts
test("shadow root 안에 위젯 스타일을 주입한다", async () => {
  const el = document.createElement(tag);
  await act(async () => {
    document.body.appendChild(el);
  });

  const style = el.shadowRoot?.querySelector("style");
  expect(style?.textContent).toContain(".fw-trigger");
});
```

**함정**: vitest는 기본적으로 CSS 처리를 끈다(`css: false`). 그래서 `?inline` 임포트가 빈
문자열로 들어오고 이 테스트는 영원히 실패한다. 설정에서 켜야 한다.

```ts
test: {
  environment: "jsdom",
  css: true, // ?inline 이 실제 CSS 를 담고 오게 한다
}
```

---

## ② 포탈이 갈 곳이 없다

모달을 만들려면 `position: fixed` 레이어가 필요하다. React에서는 보통 `createPortal` 로
`document.body` 에 붙인다. Shadow DOM에서는 이게 **둘 다 틀린 선택**이 된다.

### `document.body` 로 빼면 스타일을 잃는다

```tsx
// 모달이 shadow 밖으로 나간다 → 위젯 CSS 가 닿지 않는다
createPortal(<Dialog />, document.body);
```

위에서 본 대로 위젯 스타일은 shadow root 안에만 있다. 모달을 밖으로 내보내면 **스타일 없는
모달**이 뜬다. 게다가 호스트의 전역 `button` 규칙을 그대로 받는다.

### 컨테이너 안에 두면 갇힌다

그럼 shadow 안에 그냥 렌더하면? `position: fixed` 는 **가장 가까운 조상에 `transform`,
`filter`, `will-change` 같은 속성이 있으면 그 조상을 기준으로 배치된다.** 호스트가 위젯을
감싼 요소에 `transform` 을 걸었거나, 위젯 컨테이너에 `overflow: hidden` 이 있으면 모달이
잘리거나 엉뚱한 위치에 뜬다.

### 답: shadow root 안, 컨테이너 밖

레이어를 하나 더 만든다.

```ts
this.#container = document.createElement("div");
shadow.appendChild(this.#container);

// 모달용 레이어. shadow root 안에 둬야 위젯 스타일이 그대로 닿고,
// 컨테이너 밖에 둬야 호스트나 위젯의 overflow·transform 에 갇히지 않는다.
// 컨테이너보다 뒤에 붙여 z-index 없이도 위에 그려지게 한다.
this.#portalRoot = document.createElement("div");
this.#portalRoot.id = "portal-root";
shadow.appendChild(this.#portalRoot);
```

구조는 이렇게 된다.

```
<feedback-widget>
  #shadow-root
    ├── <style>                    위젯 스타일 (호스트 CSS 가 닿지 못하는 자리)
    ├── <div>                      React 루트 — 트리거 버튼
    └── <div id="portal-root">     모달이 여기로 간다
```

포탈 대상은 prop으로 넘긴다. 컴포넌트는 자기가 shadow 안에 있는지 알 필요가 없다.

```tsx
{open && createPortal(<Dialog />, portalContainer)}
```

**컨테이너보다 뒤에 붙이는 것**도 의도적이다. 같은 스택 컨텍스트에서는 DOM 순서가 늦은 쪽이
위에 그려지므로 `z-index` 를 쓰지 않아도 된다. `z-index` 는 호스트와 값 경쟁이 붙기 쉬운데,
그 경쟁 자체를 피할 수 있다.

두 방향을 모두 테스트로 고정한다.

```ts
test("모달은 위젯 컨테이너가 아니라 포탈 레이어에 렌더된다", async () => {
  // ... 트리거 클릭
  const portalRoot = el.shadowRoot?.querySelector("#portal-root");
  expect(portalRoot?.querySelector('[role="dialog"]')).toBeTruthy();
});

test("모달이 shadow root 밖으로 새지 않는다", async () => {
  // ... 트리거 클릭
  expect(document.body.querySelector('[role="dialog"]')).toBeNull();
});
```

---

## ③ 호스트 전역은 격리되지 않는다

여기가 제일 중요하고, 제일 늦게 발견된다.

**Shadow DOM은 스타일과 DOM 질의만 격리한다.** `document`, `window`, `document.body`,
`localStorage` 는 호스트와 공유한다. 위젯이 거기에 손을 대면 그건 **남의 페이지를 고치는 일**이다.

가장 흔한 경로가 모달의 배경 스크롤 잠금이다.

```tsx
// 모달이 열리면 배경이 스크롤되지 않게 한다
document.body.style.overflow = "hidden";
```

이 한 줄에 문제가 둘 있다.

### 문제 1: 호스트가 이미 지정해둔 값을 지운다

`overflow` 를 `""` 로 되돌리면 호스트가 원래 `auto` 로 두었던 설정이 사라진다. 잠그기 전 값을
저장해서 그대로 복원해야 한다.

```tsx
const previous = document.body.style.overflow;
document.body.style.overflow = "hidden";
// 복원할 때
document.body.style.overflow = previous;
```

### 문제 2: 위젯이 사라질 때 정리가 안 돈다

호스트는 언제든 위젯을 걷어낼 수 있다. SPA 라우팅으로 화면을 갈아치우거나, 레이아웃을 다시
그리거나, 그냥 `remove()` 를 호출한다. **모달이 열린 상태에서 그 일이 벌어지면 위젯은 사라졌는데
호스트의 스크롤만 죽은 채 남는다.**

일반 SPA라면 사용자가 새로 고침하면 끝날 일이다. 임베드 위젯은 다르다. **남의 페이지를
망가뜨린 것**이고, 위젯이 이미 사라졌으니 되돌릴 코드도 없다.

해법은 정리를 **effect cleanup**에 두는 것이다.

```tsx
useEffect(() => {
  if (!open) return;

  const previous = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  return () => {
    document.body.style.overflow = previous;
  };
}, [open]);
```

cleanup은 두 경우에 모두 실행된다.

- 모달이 닫힐 때 (`open` 이 false로 바뀌어 effect가 재실행되기 전)
- **컴포넌트가 언마운트될 때** — 즉 위젯이 걷어내지는 순간

두 번째가 핵심이다. 단, 이게 성립하려면 커스텀 엘리먼트가 제거될 때 React 루트를 실제로
`unmount()` 해야 한다. 안 하면 cleanup이 돌지 않는다. 그 처리는
[2편](./double-mount.md)에서 다룬다.

가장 중요한 테스트는 이것이다.

```ts
test("모달이 열린 채 위젯이 제거돼도 호스트 스크롤 잠금이 남지 않는다", async () => {
  document.body.style.overflow = "auto"; // 호스트가 지정해 둔 값
  const el = await mountWidget();

  await act(async () => { trigger(el).click(); });
  expect(document.body.style.overflow).toBe("hidden");

  await act(async () => { el.remove(); });

  expect(document.body.style.overflow).toBe("auto"); // 원래 값으로 복원
});
```

### 이벤트 리스너는 더 고약하다

`style` 은 값을 저장해뒀다 되돌릴 수 있다. **`document` 에 등록된 이벤트 리스너는 그게 안 되는
경우가 있다.**

`@radix-ui/react-dialog` 가 쓰는 `react-remove-scroll` 은 스크롤을 막기 위해 `document` 에
`wheel` / `touchmove` preventDefault 리스너를 등록한다. 이 리스너는 **익명 함수라 외부에서
`removeEventListener` 로 제거할 수 없다.** 오직 그 라이브러리의 cleanup effect로만 사라진다.

모달을 닫자마자 화면을 이동하면 — 호스트가 트리를 파괴하는 쪽이 더 빠르면 — cleanup이 실행되기
전에 트리가 사라지고 **리스너만 호스트 document에 남는다.** `body` 의 style을 지워봐야 리스너는
그대로다. 휠과 터치 스크롤이 영구히 죽는다.

이 경우엔 라이브러리가 정리를 마쳤다는 **관찰 가능한 신호**를 찾아야 한다. `react-remove-scroll`
은 cleanup 때 `body` 의 `data-scroll-locked` 속성을 제거한다. 그 속성이 사라질 때까지 기다린 뒤
화면을 이동하면 리스너 누수를 막을 수 있다.

교훈은 일반화된다. **호스트 전역을 건드리는 라이브러리를 쓸 때는, 그 라이브러리가 언제 정리를
마치는지 알아야 한다.** 정리 시점을 모르면 임베드 환경에서는 쓸 수 없다.

---

## 정리

| 문제 | 원인 | 해법 |
|---|---|---|
| 위젯 스타일이 적용 안 됨 | 바깥 `<link>` 가 shadow 경계를 못 넘음 | CSS를 문자열로 `<style>` 주입, 컨테이너보다 먼저 |
| 호스트 폰트·행간이 흘러듦 | 커스텀 엘리먼트 자신은 호스트 요소 | `:host { all: initial }` |
| 모달이 스타일을 잃음 | `document.body` 로 포탈 | shadow root 안에 포탈 레이어 |
| 모달이 잘림 | 컨테이너의 `overflow`·`transform` | 컨테이너 **밖**, shadow root **안** |
| 호스트 스크롤이 죽음 | `document.body` 는 격리 대상이 아님 | 이전 값 저장 + effect cleanup 복원 |
| 리스너가 영구 잔존 | 익명 함수라 제거 불가 | 라이브러리의 정리 완료 신호를 기다림 |

Shadow DOM은 **스타일과 DOM 질의를 격리한다.** 그 이상은 하지 않는다. `document`, `window`,
전역 이벤트, 스토리지는 여전히 호스트와 공유한다. 임베드 위젯에서 버그를 찾을 때 이 경계를
기억하면 절반은 줄어든다.

---

2편에서는 커스텀 엘리먼트의 생명주기와 React 루트가 어긋나는 문제를 다룬다 — **호스트가
엘리먼트를 옮기기만 해도 React 루트가 두 개가 되는** 이야기다.

→ [Web Component가 두 번 마운트될 때 React 루트도 두 개가 된다](./double-mount.md)
