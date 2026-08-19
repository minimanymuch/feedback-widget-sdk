import { act } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { defineTestWidget } from "./testing";

afterEach(async () => {
  // 위젯을 걷어내면 disconnectedCallback 이 마이크로태스크로 unmount 를 예약한다.
  // act 밖에서 돌면 React 가 경고를 뱉으므로 여기서 함께 flush 한다.
  await act(async () => {
    document.body.innerHTML = "";
  });
  document.body.style.overflow = "";
});

async function mountWidget() {
  const tag = defineTestWidget();
  const el = document.createElement(tag);
  await act(async () => {
    document.body.appendChild(el);
  });
  return el;
}

function trigger(el: HTMLElement) {
  const button = el.shadowRoot?.querySelector<HTMLButtonElement>("button");
  if (!button) throw new Error("트리거 버튼을 찾지 못했습니다.");
  return button;
}

describe("피드백 폼", () => {
  test("트리거를 누르면 폼이 열린다", async () => {
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });

    expect(el.shadowRoot?.querySelector("textarea")).toBeTruthy();
  });

  // 모달을 위젯 컨테이너 안에 그대로 두면 호스트나 위젯 자신의 overflow·transform 에
  // 갇혀 잘린다. 그렇다고 document.body 로 빼면 shadow root 안의 스타일이 닿지 않아
  // 스타일 없는 모달이 뜬다. 그래서 shadow root 안에 별도 포탈 레이어를 둔다.
  test("모달은 위젯 컨테이너가 아니라 포탈 레이어에 렌더된다", async () => {
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });

    const portalRoot = el.shadowRoot?.querySelector("#portal-root");
    expect(portalRoot?.querySelector('[role="dialog"]')).toBeTruthy();
  });

  test("모달이 shadow root 밖으로 새지 않는다", async () => {
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("호스트 페이지 오염", () => {
  test("모달이 열리면 호스트의 배경 스크롤을 잠근다", async () => {
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });

    expect(document.body.style.overflow).toBe("hidden");
  });

  test("모달을 닫으면 호스트 스크롤을 원래대로 되돌린다", async () => {
    document.body.style.overflow = "auto"; // 호스트가 이미 지정해 둔 값
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });
    const close = el.shadowRoot?.querySelectorAll("button")[1];
    await act(async () => {
      close?.click();
    });

    expect(document.body.style.overflow).toBe("auto");
  });

  // 실무에서 실제로 터진 사고의 재현.
  // 모달이 열린 상태에서 호스트가 위젯을 걷어내면, 정리가 없을 경우
  // 배경 스크롤 잠금이 호스트 페이지에 그대로 남는다.
  // 위젯은 사라졌는데 남의 페이지 스크롤이 죽은 채로 방치된다.
  test("모달이 열린 채 위젯이 제거돼도 호스트 스크롤 잠금이 남지 않는다", async () => {
    document.body.style.overflow = "auto";
    const el = await mountWidget();

    await act(async () => {
      trigger(el).click();
    });
    expect(document.body.style.overflow).toBe("hidden");

    await act(async () => {
      el.remove();
    });

    expect(document.body.style.overflow).toBe("auto");
  });
});
