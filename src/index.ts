import { FeedbackWidgetElement } from "./FeedbackWidgetElement";

export { FeedbackWidgetElement };
export type {
  FeedbackSubmission,
  FeedbackSubmitHandler,
  FeedbackSubmitInit,
} from "./FeedbackWidget";

export const TAG_NAME = "feedback-widget" as const;

declare global {
  interface HTMLElementTagNameMap {
    [TAG_NAME]: FeedbackWidgetElement;
  }

  interface HTMLElementEventMap {
    /** 위젯이 마운트를 마쳤다. 이동으로 인한 재연결에서는 발생하지 않는다. */
    "feedback-widget:ready": CustomEvent<void>;
  }
}

// 위젯은 호스트 페이지에 <script> 한 줄로 붙는다. 불러오는 즉시 쓸 수 있어야 한다.
// 스크립트가 두 번 로드돼도(다른 경로·다른 버전) 예외로 페이지를 깨뜨리지 않는다.
if (!customElements.get(TAG_NAME)) {
  customElements.define(TAG_NAME, FeedbackWidgetElement);
}
