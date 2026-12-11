const escapeCharacters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => escapeCharacters[character]);
}

export function icon(name) {
  return '<span class="icon icon-' + name + '" aria-hidden="true"></span>';
}

export function parseTimestamp(value) {
  // The database timestamps are UTC and may arrive without an offset.
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : value + "Z");
}

export function formatDate(value, showTime = false) {
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(showTime && { timeStyle: "short" }),
  }).format(date);
}

export function showMessage(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

export function errorPanel(message, action) {
  return `<div class="panel empty-state">
    <p role="alert">${escapeHtml(message)}</p>
    ${action}
  </div>`;
}

export function copyButton() {
  return `<button type="button" class="button button-secondary copy-button" data-copy>
    ${icon("copy")} <span>Copy</span>
  </button>`;
}

export async function copyLink(button, url, message) {
  const label = button.querySelector("span:last-child");
  const resetLabel = () => { label.textContent = "Copy"; };
  try {
    await navigator.clipboard.writeText(url);
    label.textContent = "Copied";
    message.textContent = "Short link copied.";
    setTimeout(resetLabel, 2000);
  } catch {
    message.textContent = "Couldn’t copy automatically. Select and copy this address: " + url;
  }
}

export function safeDestination(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

// Shows a spinner and a progress label on a button while a request runs. The
// button keeps its width so the layout does not jump.
export function setBusy(button, busy, label = "Working…") {
  if (busy) {
    if (button.getAttribute("aria-busy") === "true") return;
    button.dataset.idleLabel = button.innerHTML;
    button.style.minWidth = `${button.offsetWidth}px`;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${escapeHtml(label)}`;
    button.setAttribute("aria-busy", "true");
    button.disabled = true;
    return;
  }
  if (button.getAttribute("aria-busy") === "true") {
    button.innerHTML = button.dataset.idleLabel;
    delete button.dataset.idleLabel;
    button.style.minWidth = "";
    button.removeAttribute("aria-busy");
  }
  button.disabled = false;
}

const relativeUnits = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];

export function relativeTime(value) {
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = (date.getTime() - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of relativeUnits) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export function destinationHost(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value;
  }
}

export function formatCount(value) {
  return new Intl.NumberFormat(undefined, value >= 10000 ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(value);
}
