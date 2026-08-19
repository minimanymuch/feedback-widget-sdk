import { expect, test } from "vitest";

test("엔트리를 불러오면 feedback-widget 태그가 등록된다", async () => {
  expect(customElements.get("feedback-widget")).toBeUndefined();

  await import("./index");

  expect(customElements.get("feedback-widget")).toBeDefined();
});
