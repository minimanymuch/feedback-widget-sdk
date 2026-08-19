import { FeedbackWidgetElement } from "./FeedbackWidgetElement";

let counter = 0;

/**
 * 커스텀 엘리먼트는 한 번 define 하면 재정의할 수 없다.
 * 테스트끼리 간섭하지 않도록 매번 고유한 태그 이름으로 등록한다.
 */
export function defineTestWidget(): string {
  const tag = `feedback-widget-test-${counter++}`;
  customElements.define(tag, class extends FeedbackWidgetElement {});
  return tag;
}
