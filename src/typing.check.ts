// 이 파일은 실행되지 않는다. 호스트가 캐스팅 없이 위젯을 쓸 수 있는지
// 타입체커로 증명하는 용도다(`npm run typecheck` 가 검사한다).
import "./index";

export function hostUsage() {
  // 태그 이름만으로 구체 타입이 나온다 — as any 도, 단정도 필요 없다.
  const widget = document.createElement("feedback-widget");

  widget.onSubmitFeedback = async ({ message }, { signal }) => {
    await fetch("https://example.com/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
      signal, // 호스트가 위젯을 걷어내면 여기로 취소가 전파된다
    });
  };

  widget.addEventListener("feedback-widget:ready", (event) => {
    // 이벤트 타입도 좁혀진다
    const target: EventTarget | null = event.target;
    void target;
  });

  const found = document.querySelector("feedback-widget");
  // querySelector 도 같은 맵을 쓴다
  void found?.onSubmitFeedback;

  return widget;
}
