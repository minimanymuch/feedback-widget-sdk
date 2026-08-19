import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FeedbackWidget, type FeedbackSubmitHandler } from "./FeedbackWidget";
import widgetCss from "./widget.css?inline";

export class FeedbackWidgetElement extends HTMLElement {
  #container: HTMLElement;
  #portalRoot: HTMLElement;
  #root: Root | null = null;

  /**
   * 호스트가 등록하는 전송 핸들러.
   * 위젯은 엔드포인트도 인증도 모른다 — 그건 호스트의 것이다.
   * 프로퍼티로 두면 마운트 이후에 등록해도 동작한다(호출 시점에 읽으므로).
   */
  onSubmitFeedback?: FeedbackSubmitHandler;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });

    // 스타일은 shadow root 안에 직접 넣는다. 바깥 <link> 는 여기까지 닿지 않는다.
    // 컨테이너보다 먼저 넣어야 첫 페인트에 스타일 없는 화면이 스치지 않는다.
    const style = document.createElement("style");
    style.textContent = widgetCss;
    shadow.appendChild(style);

    this.#container = document.createElement("div");
    shadow.appendChild(this.#container);

    // 모달용 레이어. shadow root 안에 둬야 위젯 스타일이 그대로 닿고,
    // 컨테이너 밖에 둬야 호스트나 위젯의 overflow·transform 에 갇히지 않는다.
    // 컨테이너보다 뒤에 붙여 z-index 없이도 위에 그려지게 한다.
    this.#portalRoot = document.createElement("div");
    this.#portalRoot.id = "portal-root";
    shadow.appendChild(this.#portalRoot);
  }

  connectedCallback() {
    // 호스트가 엘리먼트를 DOM 안에서 옮기면 disconnected → connected 가 연달아 발생한다.
    // 루트를 이미 들고 있다면 그건 재연결이지 새 마운트가 아니다.
    if (this.#root) return;

    this.#root = createRoot(this.#container);
    this.#root.render(
      createElement(FeedbackWidget, {
        portalContainer: this.#portalRoot,
        submit: async (submission, init) => {
          await this.onSubmitFeedback?.(submission, init);
        },
      }),
    );
    this.dispatchEvent(new CustomEvent("feedback-widget:ready"));
  }

  disconnectedCallback() {
    // 여기서 곧바로 unmount 하면 단순 이동에도 위젯이 파괴된다.
    // 이동이라면 이 마이크로태스크가 도는 시점에 이미 다시 연결되어 있다.
    queueMicrotask(() => {
      if (this.isConnected) return;

      this.#root?.unmount();
      this.#root = null; // 다시 붙으면 정상적으로 새로 마운트된다
    });
  }
}
