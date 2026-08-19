# Web Component가 두 번 마운트될 때 React 루트도 두 개가 된다

증상은 이렇게 시작한다. **초기화 API가 두 번 호출된다.**

네트워크 탭에 같은 요청이 나란히 두 개 찍힌다. 코드에는 호출이 한 곳뿐이다. `useEffect` 의
의존성 배열도 비어 있다. StrictMode도 껐다. 그런데도 두 번 간다.

원인은 React가 아니라 **커스텀 엘리먼트의 생명주기**에 있었다.

이 글의 코드는 [feedback-widget-sdk](https://github.com/minimanymuch/feedback-widget-sdk)에 있고,
1편([React 앱을 Shadow DOM 안에 넣을 때 부서지는 것들](./react-in-shadow-dom.md))에서 이어진다.

---

## `connectedCallback` 은 한 번만 불리지 않는다

커스텀 엘리먼트를 처음 배울 때 이렇게 쓴다.

```ts
class FeedbackWidgetElement extends HTMLElement {
  connectedCallback() {
    createRoot(this.#container).render(<FeedbackWidget />);
  }
}
```

`connectedCallback` 은 "엘리먼트가 문서에 연결될 때" 호출된다. 그래서 마운트 지점처럼 읽힌다.
문제는 **연결이 한 번만 일어나지 않는다**는 것이다.

명세는 이렇게 정한다. 엘리먼트가 문서에서 떨어지면 `disconnectedCallback`, 다시 붙으면
`connectedCallback` 이 호출된다. 그리고 **DOM 안에서 위치를 옮기는 것은 "떼어내서 다시 붙이는
것"으로 처리된다.**

```js
slotA.appendChild(widget); // connectedCallback
slotB.appendChild(widget); // disconnectedCallback → connectedCallback
```

`appendChild` 한 번으로 두 콜백이 연달아 돈다. 별도의 "이동" 연산이 없기 때문이다.

호스트 페이지에서 이런 일은 생각보다 자주 벌어진다.

- 반응형 레이아웃이 브레이크포인트에서 요소를 다른 컨테이너로 옮긴다
- 탭이나 아코디언이 컨텐츠를 다시 배치한다
- 프레임워크가 리스트를 리렌더하며 노드 순서를 바꾼다
- 드래그 앤 드롭으로 위젯 위치가 바뀐다

위젯 입장에서는 **호스트가 언제 이걸 할지 알 수 없다.**

## 그래서 무슨 일이 벌어지나

`connectedCallback` 이 다시 돌면 `createRoot` 가 다시 실행된다. 그러면 **같은 컨테이너에
독립적인 React 루트가 두 개** 생긴다.

두 루트는 서로를 모른다. 각자 컴포넌트를 마운트하고, 각자 effect를 실행한다. 초기화 API 호출이
`useEffect` 안에 있었다면 **정확히 두 번 간다.** 이게 네트워크 탭에서 본 그 두 개다.

React는 이 상황에 경고를 내주기도 하지만, 프로덕션 빌드에서는 조용하다. 그리고 화면은
멀쩡해 보인다. 두 루트가 같은 컨테이너를 쓰니 시각적으로는 하나처럼 보이기 때문이다.
**API 중복 호출로만 드러난다.**

### 테스트로 재현하기

먼저 관찰 가능한 신호가 필요하다. 마운트를 마쳤을 때 이벤트를 하나 발생시킨다. 이건 호스트에게도
유용한 공개 인터페이스다.

```ts
connectedCallback() {
  this.#root = createRoot(this.#container);
  this.#root.render(/* ... */);
  this.dispatchEvent(new CustomEvent("feedback-widget:ready"));
}
```

그리고 이동을 흉내 낸다.

```ts
test("호스트가 엘리먼트를 다른 부모로 옮겨도 위젯은 한 번만 마운트된다", async () => {
  const el = document.createElement(tag);
  const first = document.createElement("div");
  const second = document.createElement("div");
  document.body.append(first, second);

  let ready = 0;
  el.addEventListener("feedback-widget:ready", () => { ready += 1; });

  await act(async () => { first.appendChild(el); });
  await act(async () => { second.appendChild(el); }); // 이동

  expect(ready).toBe(1);
});
```

방어가 없으면 결과는 이렇다.

```
AssertionError: expected 2 to be 1
```

---

## 1차 해결: 증상이 나타난 곳을 막는다 (그리고 실패한다)

여기서 자연스럽게 떠오르는 해법이 있다. **API 호출을 잠그는 것**이다. 증상이 API 중복 호출이니
API 호출 지점에서 막는다.

실무에서 처음 쓴 코드는 이런 형태였다. 3중 방어였다.

```ts
let globalConnectionLock = false;
let globalConnectionTimestamp = 0;

// 컴포넌트 안에서
const now = Date.now();

// 1차: 모듈 레벨 전역 변수 (동기적, 가장 빠름)
if (globalConnectionLock) return false;

// 2차: 타임스탬프 (3초 이내 재시도 차단)
if (globalConnectionTimestamp && now - globalConnectionTimestamp < 3000) return false;

// 3차: sessionStorage (컴포넌트가 완전히 재마운트돼도 살아남는 층)
const storedLock = sessionStorage.getItem(connectionKey);
if (storedLock && now - parseInt(storedLock) < 3000) return false;

globalConnectionLock = true;
globalConnectionTimestamp = now;
sessionStorage.setItem(connectionKey, now.toString());
```

커밋 메시지에는 "완벽한 중복 차단"이라고 적었다. **다음 날 문제가 터졌다.**

### 부작용: 정상 사용자가 차단됐다

증상은 이랬다. 연동 이력이 없는 신규 사용자가 화면에 들어오면 아무것도 못 했다. 새로 고침도
먹지 않았다. 잠금이 정상 경로까지 막고 있었다.

문제는 **잠금의 범위**였다. `globalConnectionLock` 은 모듈 레벨 변수이고 `sessionStorage` 는
탭 전체가 공유한다. 둘 다 **"이 위젯 인스턴스"보다 훨씬 넓다.**

- 한 페이지에 위젯이 두 개 있으면 → **두 번째 위젯이 통째로 차단된다**
- 사용자가 화면을 나갔다 다시 들어오면 → sessionStorage 잠금이 3초간 살아 있어 차단된다
- 첫 시도가 실패로 끝나면 → 잠금 해제 조건을 놓친 경로에서 영구 차단된다

이걸 데모에서 그대로 재현할 수 있다. 전역 잠금 버전으로 바꿔놓고 테스트를 돌리면 이렇게 된다.

```
× 마운트를 마치면 ready 이벤트를 한 번 발생시킨다      → expected +0 to be 1
× 다른 부모로 옮겨도 위젯은 한 번만 마운트된다          → expected +0 to be 1
× 한 페이지에 위젯이 여러 개 있으면 각각 마운트된다      → expected +0 to be 1
```

**세 개가 깨진다.** 정작 막으려던 이중 마운트 테스트까지 실패한다. 전역 잠금이 테스트 사이에도
살아남아 첫 마운트 이후 모든 것을 막기 때문이다. 전역 상태의 위험성이 그대로 드러난다.

### 왜 애초에 방향이 틀렸나

3중 방어는 **증상을 막는 코드**였다. API가 두 번 호출되는 게 문제이니 API 호출을 막았다.

하지만 진짜 원인은 API 호출이 아니다. **React 루트가 두 개 생기는 것**이다. 루트가 둘이면
컴포넌트도 둘이고, 상태도 둘이고, effect도 둘이다. API 호출만 막아도 나머지 중복은 남는다.
그리고 그걸 막으려고 잠금을 넓히면 정상 경로가 걸린다.

3초라는 숫자도 근거가 없었다. 그보다 늦게 두 번째 마운트가 오면 통과하고, 그보다 빠르게 정상
재진입하면 차단된다. **매직넘버로 타이밍을 추측하고 있었다는 건 원인을 모른다는 신호였다.**

---

## 근본 해결: 루트를 인스턴스가 들고 있는다

원인 지점은 `connectedCallback` 이고, 필요한 건 하나다. **이미 마운트했으면 다시 하지 않는다.**

```ts
export class FeedbackWidgetElement extends HTMLElement {
  #root: Root | null = null;

  connectedCallback() {
    // 호스트가 엘리먼트를 DOM 안에서 옮기면 disconnected → connected 가 연달아 발생한다.
    // 루트를 이미 들고 있다면 그건 재연결이지 새 마운트가 아니다.
    if (this.#root) return;

    this.#root = createRoot(this.#container);
    this.#root.render(/* ... */);
    this.dispatchEvent(new CustomEvent("feedback-widget:ready"));
  }
}
```

`#root` 는 **인스턴스 필드**다. 이게 전부다. 매직넘버도, 타임스탬프도, 스토리지도 없다.

핵심은 **방어 범위가 정확히 필요한 만큼**이라는 점이다. 한 엘리먼트가 자기 루트를 두 번 만들지
않게 하는 것이 목표였고, 그건 인스턴스 스코프에서 완결된다. 전역으로 넓힐 이유가 처음부터
없었다.

### 정상 경로를 막지 않는다는 것도 테스트한다

방어를 넣었으면 **그 방어가 막아서는 안 될 것을 막지 않는지** 확인해야 한다. 1차 해결의 실패가
바로 이 지점이었으니까.

```ts
// 중복 마운트를 모듈 레벨 전역 변수나 sessionStorage 로 막으면 페이지의 두 번째
// 위젯이 통째로 차단된다 — 실무에서 실제로 터졌던 부작용이다.
// 방어는 반드시 인스턴스 단위여야 한다.
test("한 페이지에 위젯이 여러 개 있으면 각각 마운트된다", async () => {
  const first = document.createElement(tag);
  const second = document.createElement(tag);

  let readyFirst = 0;
  let readySecond = 0;
  first.addEventListener("feedback-widget:ready", () => { readyFirst += 1; });
  second.addEventListener("feedback-widget:ready", () => { readySecond += 1; });

  await act(async () => { document.body.append(first, second); });

  expect(readyFirst).toBe(1);
  expect(readySecond).toBe(1);
});
```

이 테스트는 지금 구현에서는 그냥 통과한다. **그래서 가치가 있다.** 누군가 나중에 "전역으로
막는 게 확실하지"라고 생각해 코드를 바꾸면 즉시 깨진다. 사고를 한 번 겪은 조직이 그 사고를
다시 겪지 않게 하는 방법은 이런 테스트뿐이다.

---

## 남은 절반: 이동과 제거를 구분해야 한다

`if (this.#root) return;` 만 넣으면 새 문제가 생긴다. **루트를 영원히 정리하지 않는다.**

엘리먼트가 문서에서 완전히 제거돼도 React 루트는 살아 있다. 컴포넌트도, effect도, 구독도, 타이머도
그대로다. 메모리가 새고, 1편에서 본 **호스트 전역 정리(스크롤 잠금 복원)도 실행되지 않는다.**

그럼 `disconnectedCallback` 에서 정리하면 되지 않나?

```ts
disconnectedCallback() {
  this.#root?.unmount(); // ✗ 이동만 해도 위젯이 파괴된다
  this.#root = null;
}
```

안 된다. **이동도 `disconnectedCallback` 을 발생시킨다.** 위치만 바꿨는데 위젯이 파괴되고, 입력 중이던
내용이 사라지고, 열려 있던 모달이 닫힌다.

명세에는 "이동인지 제거인지" 알려주는 인자가 없다. 두 경우 모두 똑같이 `disconnectedCallback` 이다.

### 한 틱 뒤에 물어본다

구분할 방법이 있다. **이동이라면 같은 작업 안에서 곧바로 다시 연결된다.** 그래서 정리를
마이크로태스크로 미뤄두고, 그 시점에 아직 연결이 안 됐는지 확인하면 된다.

```ts
disconnectedCallback() {
  // 여기서 곧바로 unmount 하면 단순 이동에도 위젯이 파괴된다.
  // 이동이라면 이 마이크로태스크가 도는 시점에 이미 다시 연결되어 있다.
  queueMicrotask(() => {
    if (this.isConnected) return;

    this.#root?.unmount();
    this.#root = null; // 다시 붙으면 정상적으로 새로 마운트된다
  });
}
```

`appendChild` 로 옮기면 remove와 insert가 같은 동기 작업 안에서 끝나므로, 마이크로태스크가 돌 때
`isConnected` 는 이미 `true` 다. 진짜 제거였다면 `false` 로 남아 있다.

### 마지막 줄이 없으면 또 같은 사고가 난다

`this.#root = null` 을 빼면 어떻게 되나. 제거할 때 unmount는 되지만 `#root` 에 죽은 루트 참조가
남는다. 그러면 다시 붙였을 때 `if (this.#root) return;` 에 걸려 **아무것도 렌더되지 않는다.**

이게 1차 해결에서 겪은 "새로 고침이 안 되는" 증상과 **똑같은 형태**다. 방어가 복구 경로를 막는
것이다. 그래서 이것도 테스트로 고정한다.

```ts
test("제거된 뒤 다시 붙으면 위젯이 새로 마운트된다", async () => {
  await act(async () => { document.body.appendChild(el); });
  await act(async () => { el.remove(); });
  await act(async () => { document.body.appendChild(el); });

  expect(ready).toBe(2);
  expect(el.shadowRoot?.querySelector("button")).toBeTruthy();
});
```

`this.#root = null` 을 지우고 돌려보면 `expected 1 to be 2` 로 실패한다. **테스트가 실제로
그 한 줄을 지키고 있다는 확인**이다. 통과하는 테스트를 믿으려면 이 검증이 필요하다.

---

## 정리

```ts
export class FeedbackWidgetElement extends HTMLElement {
  #root: Root | null = null;

  connectedCallback() {
    if (this.#root) return;              // 이동으로 인한 재연결은 새 마운트가 아니다
    this.#root = createRoot(this.#container);
    this.#root.render(/* ... */);
  }

  disconnectedCallback() {
    queueMicrotask(() => {               // 이동이면 이 시점에 이미 다시 연결돼 있다
      if (this.isConnected) return;
      this.#root?.unmount();             // 제거일 때만 정리 → effect cleanup 이 돈다
      this.#root = null;                 // 다시 붙으면 새로 마운트된다
    });
  }
}
```

12줄이다. 처음 쓴 3중 방어는 50줄이 넘었고, 매직넘버와 전역 상태와 스토리지를 썼고, 정상
사용자를 막았다.

### 얻은 것

**증상이 있는 곳과 원인이 있는 곳은 다르다.** API가 두 번 호출된다는 증상은 API 호출 지점에서
가장 잘 보인다. 그래서 거기서 막으려 든다. 하지만 원인은 생명주기 위에 있었고, 거기서는 한 줄로
끝났다.

**방어의 범위는 정확히 필요한 만큼이어야 한다.** 전역 변수와 sessionStorage는 "확실하게 막는"
수단처럼 보이지만, 실제로는 막아서는 안 될 것까지 막는다. 인스턴스 문제는 인스턴스 스코프에서
푼다.

**매직넘버는 원인을 모른다는 신호다.** 3초를 고른 근거가 없었다는 건 타이밍을 추측하고 있었다는
뜻이고, 추측으로 만든 방어는 양쪽으로 틀린다.

**방어를 넣었으면 그 방어가 정상 경로를 막지 않는지도 테스트한다.** 이 글의 사고는 전부 "막는
것"은 성공했고 "막지 않아야 할 것"에서 실패했다. 후자를 검증하는 테스트가 없으면 같은 사고가
반복된다.
