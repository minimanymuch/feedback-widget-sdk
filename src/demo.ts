import { TAG_NAME } from "./index";

const slotA = document.querySelector<HTMLElement>("#slot-a");
const slotB = document.querySelector<HTMLElement>("#slot-b");
const countEl = document.querySelector<HTMLElement>("#count");
const logEl = document.querySelector<HTMLElement>("#log");

if (!slotA || !slotB || !countEl || !logEl) {
  throw new Error("데모 페이지 마크업이 예상과 다릅니다.");
}

let mounts = 0;
const lines: string[] = [];

function log(message: string) {
  lines.unshift(message);
  logEl!.textContent = lines.slice(0, 8).join("\n");
}

function createWidget(label: string) {
  const el = document.createElement(TAG_NAME);
  el.addEventListener("feedback-widget:ready", () => {
    mounts += 1;
    countEl!.textContent = String(mounts);
    log(`ready — ${label} (누적 ${mounts})`);
  });
  return el;
}

const widget = createWidget("widget 1");
slotA.appendChild(widget);

document.querySelector("#move")?.addEventListener("click", () => {
  const target = widget.parentElement === slotA ? slotB : slotA;
  target.appendChild(widget);
  log(`이동 → ${target.id} (마운트 횟수는 그대로여야 함)`);
});

document.querySelector("#remove")?.addEventListener("click", () => {
  widget.remove();
  log("제거 — React 루트가 정리됨");
});

document.querySelector("#attach")?.addEventListener("click", () => {
  if (widget.isConnected) {
    log("이미 붙어 있음");
    return;
  }
  slotA.appendChild(widget);
  log("재부착 — 새로 마운트되어야 함");
});

let extra = 1;
document.querySelector("#add")?.addEventListener("click", () => {
  extra += 1;
  slotB.appendChild(createWidget(`widget ${extra}`));
  log(`위젯 추가 — 인스턴스마다 독립적으로 마운트되어야 함`);
});
