import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FeedbackWidget } from "./FeedbackWidget";

export class FeedbackWidgetElement extends HTMLElement {
  #container: HTMLElement;
  #root: Root | null = null;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    this.#container = document.createElement("div");
    shadow.appendChild(this.#container);
  }

  connectedCallback() {
    // 호스트가 엘리먼트를 DOM 안에서 옮기면 disconnected → connected 가 연달아 발생한다.
    // 루트를 이미 들고 있다면 그건 재연결이지 새 마운트가 아니다.
    if (this.#root) return;

    this.#root = createRoot(this.#container);
    this.#root.render(createElement(FeedbackWidget));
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
