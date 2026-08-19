import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export interface FeedbackWidgetProps {
  /** shadow root 안의 포탈 레이어. 모달은 여기에 렌더된다. */
  portalContainer: HTMLElement;
}

export function FeedbackWidget({ portalContainer }: FeedbackWidgetProps) {
  const [open, setOpen] = useState(false);

  // 배경 스크롤 잠금은 호스트의 body 를 건드리는 일이다.
  // 정리를 effect cleanup 에 두면 모달을 닫을 때뿐 아니라 위젯이 통째로
  // 언마운트될 때도 실행된다 — 모달이 열린 채 호스트가 위젯을 걷어내도
  // 남의 페이지 스크롤이 죽은 채로 남지 않는다.
  useEffect(() => {
    if (!open) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="fw-trigger"
        onClick={() => setOpen(true)}
      >
        피드백 보내기
      </button>
      {open &&
        createPortal(
          <div className="fw-backdrop">
            <div className="fw-dialog" role="dialog" aria-label="피드백 보내기">
              <p className="fw-title">무엇이 불편하셨나요?</p>
              <textarea
                className="fw-textarea"
                aria-label="의견"
                placeholder="자유롭게 남겨주세요"
              />
              <div className="fw-actions">
                <button
                  type="button"
                  className="fw-close"
                  onClick={() => setOpen(false)}
                >
                  닫기
                </button>
              </div>
            </div>
          </div>,
          portalContainer,
        )}
    </>
  );
}
