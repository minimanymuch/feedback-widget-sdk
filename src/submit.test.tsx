import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { FeedbackSubmission } from "./FeedbackWidget";
import type { FeedbackWidgetElement } from "./FeedbackWidgetElement";
import { defineTestWidget } from "./testing";

afterEach(async () => {
  await act(async () => {
    document.body.innerHTML = "";
  });
});

async function openForm() {
  const tag = defineTestWidget();
  const el = document.createElement(tag) as FeedbackWidgetElement;
  await act(async () => {
    document.body.appendChild(el);
  });
  return el;
}

function shadow(el: FeedbackWidgetElement) {
  const root = el.shadowRoot;
  if (!root) throw new Error("shadow root 가 없습니다.");
  return root;
}

async function fillAndSubmit(el: FeedbackWidgetElement, message: string) {
  await act(async () => {
    shadow(el).querySelector<HTMLButtonElement>(".fw-trigger")?.click();
  });
  const textarea = shadow(el).querySelector<HTMLTextAreaElement>("textarea");
  await act(async () => {
    fireEvent.change(textarea!, { target: { value: message } });
  });
  await act(async () => {
    shadow(el).querySelector<HTMLButtonElement>(".fw-submit")?.click();
  });
}

describe("의견 전송", () => {
  test("전송하면 호스트가 등록한 핸들러를 호출한다", async () => {
    const el = await openForm();
    const received: FeedbackSubmission[] = [];
    el.onSubmitFeedback = async (submission) => {
      received.push(submission);
    };

    await fillAndSubmit(el, "버튼이 안 눌려요");

    expect(received).toEqual([{ message: "버튼이 안 눌려요" }]);
  });

  test("공백만 입력하면 전송하지 않는다", async () => {
    const el = await openForm();
    let calls = 0;
    el.onSubmitFeedback = async () => {
      calls += 1;
    };

    await fillAndSubmit(el, "   ");

    expect(calls).toBe(0);
  });

  test("전송 중에는 다시 눌러도 중복 전송되지 않는다", async () => {
    const el = await openForm();
    let calls = 0;
    let release: () => void = () => {};
    el.onSubmitFeedback = async () => {
      calls += 1;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    };

    await fillAndSubmit(el, "의견");
    await act(async () => {
      shadow(el).querySelector<HTMLButtonElement>(".fw-submit")?.click();
    });

    expect(calls).toBe(1);

    // 보류 중인 전송을 풀어주고 상태 변경까지 flush 한다.
    await act(async () => {
      release();
    });
  });

  // 임베드 위젯에서만 생기는 문제.
  // 호스트는 언제든 위젯을 걷어낼 수 있다(라우팅, 레이아웃 교체).
  // 전송이 진행 중이었다면 위젯은 사라졌는데 요청만 계속 날아간다.
  // 호스트에게 취소 신호를 넘겨서 정리할 기회를 준다.
  test("전송 중 위젯이 제거되면 진행 중인 전송을 취소한다", async () => {
    const el = await openForm();
    let aborted = false;
    el.onSubmitFeedback = async (_submission, { signal }) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      await new Promise<void>(() => {}); // 응답이 오지 않는 상태를 흉내 낸다
    };

    await fillAndSubmit(el, "의견");
    expect(aborted).toBe(false);

    await act(async () => {
      el.remove();
    });

    expect(aborted).toBe(true);
  });
});

describe("전송 결과", () => {
  test("성공하면 감사 메시지를 보여준다", async () => {
    const el = await openForm();
    el.onSubmitFeedback = async () => {};

    await fillAndSubmit(el, "잘 쓰고 있어요");

    expect(shadow(el).textContent).toContain("감사");
  });

  test("전송을 마친 뒤 다시 열면 처음 상태로 돌아간다", async () => {
    const el = await openForm();
    el.onSubmitFeedback = async () => {};

    await fillAndSubmit(el, "첫 번째 의견");
    expect(shadow(el).textContent).toContain("감사");

    // 성공 화면의 닫기 → 트리거로 다시 열기
    await act(async () => {
      shadow(el).querySelector<HTMLButtonElement>(".fw-dialog button")?.click();
    });
    await act(async () => {
      shadow(el).querySelector<HTMLButtonElement>(".fw-trigger")?.click();
    });

    expect(shadow(el).textContent).not.toContain("감사");
    expect(shadow(el).querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
  });

  // 실패했을 때 사용자가 쓴 글을 날리면 최악이다.
  // 다시 쓰라고 요구하는 위젯은 두 번 쓰이지 않는다.
  test("실패하면 오류를 알리고 입력한 내용을 잃지 않는다", async () => {
    const el = await openForm();
    el.onSubmitFeedback = async () => {
      throw new Error("network down");
    };

    await fillAndSubmit(el, "공들여 쓴 긴 의견");

    expect(shadow(el).querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(shadow(el).querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "공들여 쓴 긴 의견",
    );
  });
});
