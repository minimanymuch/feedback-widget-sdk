import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface FeedbackSubmission {
  message: string;
}

export interface FeedbackSubmitInit {
  /**
   * 호스트가 위젯을 걷어내면 취소된다. fetch 에 그대로 넘기면 된다.
   * 임베드 위젯은 자기 생명주기를 스스로 통제하지 못하므로 이 신호가 필요하다.
   */
  signal: AbortSignal;
}

/** 호스트가 등록하는 전송 핸들러. 인증·엔드포인트는 호스트가 쥔다. */
export type FeedbackSubmitHandler = (
  submission: FeedbackSubmission,
  init: FeedbackSubmitInit,
) => Promise<void>;

type Status = "editing" | "sending" | "sent" | "failed";

export interface FeedbackWidgetProps {
  /** shadow root 안의 포탈 레이어. 모달은 여기에 렌더된다. */
  portalContainer: HTMLElement;
  submit: FeedbackSubmitHandler;
}

export function FeedbackWidget({
  portalContainer,
  submit,
}: FeedbackWidgetProps) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  const [status, setStatus] = useState<Status>("editing");
  const inFlight = useRef<AbortController | null>(null);

  // 언마운트되면 진행 중인 전송을 취소한다.
  // 호스트가 위젯을 걷어냈는데 요청만 계속 날아가는 상황을 막는다.
  useEffect(() => {
    return () => {
      inFlight.current?.abort();
    };
  }, []);

  // 닫으면 처음 상태로 돌린다. 초기화하지 않으면 다시 열었을 때
  // 지난 전송의 감사 화면이나 이전 입력이 그대로 남는다.
  function closeAndReset() {
    setOpen(false);
    setStatus("editing");
    setMessage("");
  }

  const trimmed = message.trim();
  const canSubmit = trimmed.length > 0 && status !== "sending";

  async function handleSubmit() {
    if (!canSubmit) return;

    const controller = new AbortController();
    inFlight.current = controller;
    setStatus("sending");
    try {
      await submit({ message: trimmed }, { signal: controller.signal });
      // 취소된 경우는 이미 언마운트된 뒤다 — 상태를 건드리지 않는다.
      if (!controller.signal.aborted) setStatus("sent");
    } catch {
      // 실패해도 입력은 그대로 남긴다. 다시 쓰라고 요구하는 위젯은 두 번 쓰이지 않는다.
      if (!controller.signal.aborted) setStatus("failed");
    } finally {
      if (!controller.signal.aborted) inFlight.current = null;
    }
  }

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
              {status === "sent" ? (
                <>
                  <p className="fw-title">감사합니다</p>
                  <p className="fw-note">의견이 전달되었습니다.</p>
                  <div className="fw-actions">
                    <button
                      type="button"
                      className="fw-primary"
                      onClick={closeAndReset}
                    >
                      닫기
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="fw-title">무엇이 불편하셨나요?</p>
                  {status === "failed" && (
                    <p className="fw-error" role="alert">
                      전송에 실패했습니다. 잠시 후 다시 시도해 주세요.
                    </p>
                  )}
                  <textarea
                    className="fw-textarea"
                    aria-label="의견"
                    placeholder="자유롭게 남겨주세요"
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                  />
                  <div className="fw-actions">
                    <button
                      type="button"
                      className="fw-close"
                      onClick={closeAndReset}
                    >
                      닫기
                    </button>
                    <button
                      type="button"
                      className="fw-primary fw-submit"
                      disabled={!canSubmit}
                      onClick={() => {
                        void handleSubmit();
                      }}
                    >
                      {status === "sending" ? "보내는 중…" : "보내기"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          portalContainer,
        )}
    </>
  );
}
