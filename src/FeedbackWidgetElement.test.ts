import { act } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { defineTestWidget } from "./testing";

afterEach(async () => {
  // 위젯을 걷어내면 disconnectedCallback 이 마이크로태스크로 unmount 를 예약한다.
  // act 밖에서 돌면 React 가 경고를 뱉으므로 여기서 함께 flush 한다.
  await act(async () => {
    document.body.innerHTML = "";
  });
});

describe("FeedbackWidgetElement", () => {
  // 호스트의 CSS 는 shadow 경계를 넘지 못하지만, 위젯 자신의 CSS 도 마찬가지다.
  // 스타일을 shadow root 안에 직접 주입해야 위젯이 스타일을 갖는다.
  test("shadow root 안에 위젯 스타일을 주입한다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);

    await act(async () => {
      document.body.appendChild(el);
    });

    const style = el.shadowRoot?.querySelector("style");
    expect(style?.textContent).toContain(".fw-trigger");
  });

  test("호스트에 붙으면 shadow root 안에 위젯을 렌더한다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);

    await act(async () => {
      document.body.appendChild(el);
    });

    const trigger = el.shadowRoot?.querySelector("button");
    expect(trigger).toBeTruthy();
    expect(trigger?.textContent).toContain("피드백");
  });

  test("마운트를 마치면 ready 이벤트를 한 번 발생시킨다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);
    let ready = 0;
    el.addEventListener("feedback-widget:ready", () => {
      ready += 1;
    });

    await act(async () => {
      document.body.appendChild(el);
    });

    expect(ready).toBe(1);
  });

  // 실무에서 실제로 겪은 버그의 재현.
  // 호스트가 레이아웃을 재배치하며 엘리먼트를 옮기면 disconnected → connected 가
  // 연달아 발생하고, 방어가 없으면 createRoot 가 다시 실행되어
  // 독립적인 React 루트가 두 개 생긴다. 결과는 초기화 API 중복 호출.
  test("호스트가 엘리먼트를 다른 부모로 옮겨도 위젯은 한 번만 마운트된다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);
    const first = document.createElement("div");
    const second = document.createElement("div");
    document.body.append(first, second);

    let ready = 0;
    el.addEventListener("feedback-widget:ready", () => {
      ready += 1;
    });

    await act(async () => {
      first.appendChild(el);
    });
    await act(async () => {
      second.appendChild(el); // 이동 = disconnectedCallback + connectedCallback
    });

    expect(ready).toBe(1);
  });

  // 위 방어가 정상 케이스를 막지 않는지 고정한다.
  // 중복 마운트를 모듈 레벨 전역 변수나 sessionStorage 로 막으면 페이지의 두 번째
  // 위젯이 통째로 차단된다 — 실무에서 실제로 터졌던 부작용이다.
  // 방어는 반드시 인스턴스 단위여야 한다.
  test("한 페이지에 위젯이 여러 개 있으면 각각 마운트된다", async () => {
    const tag = defineTestWidget();
    const first = document.createElement(tag);
    const second = document.createElement(tag);

    let readyFirst = 0;
    let readySecond = 0;
    first.addEventListener("feedback-widget:ready", () => {
      readyFirst += 1;
    });
    second.addEventListener("feedback-widget:ready", () => {
      readySecond += 1;
    });

    await act(async () => {
      document.body.append(first, second);
    });

    expect(readyFirst).toBe(1);
    expect(readySecond).toBe(1);
  });

  // 이동과 진짜 제거를 구분해야 한다.
  // disconnectedCallback 에서 곧바로 unmount 하면 이동만 해도 위젯이 파괴되고,
  // 아무것도 안 하면 제거된 위젯의 React 루트가 그대로 남아 메모리가 샌다.
  test("엘리먼트가 DOM에서 완전히 제거되면 React 루트를 정리한다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);

    await act(async () => {
      document.body.appendChild(el);
    });
    expect(el.shadowRoot?.querySelector("button")).toBeTruthy();

    await act(async () => {
      el.remove();
    });

    expect(el.shadowRoot?.querySelector("button")).toBeNull();
  });

  // 제거했다가 다시 붙이면 정상 동작해야 한다.
  // 실무에서는 중복 방지 잠금이 이 경로까지 막아 화면을 새로고침할 수 없게 됐다.
  test("제거된 뒤 다시 붙으면 위젯이 새로 마운트된다", async () => {
    const tag = defineTestWidget();
    const el = document.createElement(tag);
    let ready = 0;
    el.addEventListener("feedback-widget:ready", () => {
      ready += 1;
    });

    await act(async () => {
      document.body.appendChild(el);
    });
    await act(async () => {
      el.remove();
    });
    await act(async () => {
      document.body.appendChild(el);
    });

    expect(ready).toBe(2);
    expect(el.shadowRoot?.querySelector("button")).toBeTruthy();
  });
});
