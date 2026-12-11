// Small SVG/HTML charts for the dashboard and analytics pages. One series in the
// brand accent, hairline grid, value-first tooltips, and a table view for every chart.
import { escapeHtml, formatCount } from "./ui.js";

const SVG = "http://www.w3.org/2000/svg";
const AXIS_WIDTH = 36;
const AXIS_BAND = 26;
const PLOT_HEIGHT = 180;

function svgNode(name, attributes = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

// Dates arrive as YYYY-MM-DD; build them in local time so the day never shifts.
function parseDay(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

const shortDay = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });

function niceScale(max) {
  if (max <= 0) return { top: 4, step: 2 };
  const rough = max / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough && Number.isInteger(candidate)) ?? Math.ceil(rough);
  return { top: Math.ceil(max / step) * step, step };
}

// A column whose top corners are rounded and whose base sits square on the baseline.
function columnPath(x, y, width, height) {
  const radius = Math.min(4, width / 2, height);
  const bottom = y + height;
  return `M${x},${bottom}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + width - radius}Q${x + width},${y} ${x + width},${y + radius}V${bottom}Z`;
}

function dataTable(caption, headers, rows) {
  return `<details class="chart-table"><summary>Show as table</summary>
    <table><caption class="visually-hidden">${escapeHtml(caption)}</caption>
      <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></details>`;
}

/**
 * Clicks per day as columns. Hover or focus a day to read it; arrow keys move
 * between days. Re-renders when its container changes width.
 */
export function columnChart(container, daily, { title, signal }) {
  container.innerHTML = `<div class="chart-frame"><div class="chart-tooltip" role="status" hidden></div></div>
    ${dataTable(title, ["Day", "Clicks"], daily.map((entry) => [longDay.format(parseDay(entry.date)), formatCount(entry.clicks)]))}`;
  const frame = container.querySelector(".chart-frame");
  const tooltip = frame.querySelector(".chart-tooltip");
  const values = daily.map((entry) => entry.clicks);
  const { top, step } = niceScale(Math.max(...values));
  let active = -1;
  let columns = [];
  let geometry = null;

  function showTooltip(index) {
    if (!geometry || index < 0) {
      tooltip.hidden = true;
      columns.forEach((column) => column?.classList.remove("is-active"));
      active = -1;
      return;
    }
    active = index;
    columns.forEach((column, position) => column?.classList.toggle("is-active", position === index));
    const entry = daily[index];
    tooltip.replaceChildren();
    const value = document.createElement("strong");
    value.textContent = `${formatCount(entry.clicks)} ${entry.clicks === 1 ? "click" : "clicks"}`;
    const label = document.createElement("span");
    label.textContent = longDay.format(parseDay(entry.date));
    tooltip.append(value, label);
    tooltip.hidden = false;
    const center = geometry.left + geometry.slot * (index + 0.5);
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.min(Math.max(center, half), geometry.width - half)}px`;
    tooltip.style.top = `${geometry.yOf(entry.clicks) - 10}px`;
  }

  function draw() {
    const width = frame.clientWidth;
    if (!width) return;
    const plotWidth = width - AXIS_WIDTH;
    const slot = plotWidth / daily.length;
    const barWidth = Math.max(1, Math.min(24, slot - 2));
    const yOf = (value) => PLOT_HEIGHT - (value / top) * PLOT_HEIGHT + 8;
    geometry = { left: AXIS_WIDTH, slot, width, yOf };

    const svg = svgNode("svg", {
      width, height: PLOT_HEIGHT + 8 + AXIS_BAND, class: "chart-svg", tabindex: "0", role: "group",
      "aria-label": `${title}. Use the left and right arrow keys to read each day.`,
    });
    for (let tick = 0; tick <= top; tick += step) {
      const y = yOf(tick);
      svg.append(svgNode("line", { x1: AXIS_WIDTH, x2: width, y1: y, y2: y, class: tick ? "chart-grid" : "chart-baseline" }));
      const label = svgNode("text", { x: AXIS_WIDTH - 8, y: y + 4, class: "chart-tick", "text-anchor": "end" });
      label.textContent = formatCount(tick);
      svg.append(label);
    }
    columns = values.map((value, index) => {
      if (!value) return null;
      const x = AXIS_WIDTH + slot * index + (slot - barWidth) / 2;
      const y = yOf(value);
      const column = svgNode("path", { d: columnPath(x, y, barWidth, yOf(0) - y), class: "chart-column" });
      svg.append(column);
      return column;
    });
    // About five evenly spaced day labels, always including the latest day.
    const every = Math.max(1, Math.ceil(daily.length / 5));
    daily.forEach((entry, index) => {
      if ((daily.length - 1 - index) % every) return;
      const label = svgNode("text", {
        x: AXIS_WIDTH + slot * (index + 0.5), y: PLOT_HEIGHT + 8 + 18, class: "chart-tick",
        "text-anchor": index === daily.length - 1 ? "end" : "middle",
      });
      if (index === daily.length - 1) label.setAttribute("x", width);
      label.textContent = shortDay.format(parseDay(entry.date));
      svg.append(label);
    });
    // Hit targets span the whole day, taller and wider than the column.
    daily.forEach((_, index) => {
      const hit = svgNode("rect", { x: AXIS_WIDTH + slot * index, y: 0, width: slot, height: PLOT_HEIGHT + 8, class: "chart-hit" });
      hit.addEventListener("pointerenter", () => showTooltip(index));
      svg.append(hit);
    });
    svg.addEventListener("pointerleave", () => showTooltip(-1));
    svg.addEventListener("focus", () => showTooltip(active < 0 ? daily.length - 1 : active));
    svg.addEventListener("blur", () => showTooltip(-1));
    svg.addEventListener("keydown", (event) => {
      const moves = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
      if (event.key === "Escape") return showTooltip(-1);
      if (!(event.key in moves)) return;
      event.preventDefault();
      const next = Math.min(daily.length - 1, Math.max(0, (active < 0 ? daily.length - 1 : active) + moves[event.key]));
      showTooltip(next);
    });
    frame.querySelector("svg")?.remove();
    frame.prepend(svg);
    if (active >= 0) showTooltip(active);
  }

  draw();
  const observer = new ResizeObserver(() => draw());
  observer.observe(frame);
  signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
}

// A 14-point trend line for a stat tile: de-emphasised line, latest point in the accent.
export function sparkline(values) {
  const width = 104;
  const height = 30;
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => [
    (index / Math.max(1, values.length - 1)) * (width - 8) + 4,
    height - 5 - (value / max) * (height - 10),
  ]);
  const [lastX, lastY] = points.at(-1);
  return `<svg class="sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
    <polyline points="${points.map((point) => point.join(",")).join(" ")}" />
    <circle cx="${lastX}" cy="${lastY}" r="4" /></svg>`;
}

// Ranked horizontal bars with the count at each bar's end.
export function barList(rows, { empty = "No clicks in this period." } = {}) {
  if (!rows.length) return `<p class="breakdown-empty">${escapeHtml(empty)}</p>`;
  const total = rows.reduce((sum, row) => sum + row.clicks, 0);
  const max = Math.max(...rows.map((row) => row.clicks));
  return `<ul class="bar-list">${rows.map((row) => {
    const share = Math.round((row.clicks / total) * 100);
    return `<li title="${escapeHtml(row.name)}: ${formatCount(row.clicks)} clicks (${share}%)">
      <div class="bar-label"><span>${escapeHtml(row.name)}</span><strong>${formatCount(row.clicks)}</strong></div>
      <div class="bar-track" aria-hidden="true"><span style="width: ${Math.max(2, (row.clicks / max) * 100)}%"></span></div>
    </li>`;
  }).join("")}</ul>`;
}

// Change against the previous period of the same length. Up is good for clicks.
// A short signed chip (arrow + text, never colour alone) and the period beside it.
export function deltaBadge(current, previous, period) {
  const against = `<span class="delta-period">vs ${escapeHtml(period)}</span>`;
  if (!current && !previous) return `<p class="delta-row"><span class="delta-period">No clicks in the ${escapeHtml(period)} either</span></p>`;
  if (current === previous) return `<p class="delta-row"><span class="delta flat">No change</span> ${against}</p>`;
  const up = current > previous;
  const amount = previous ? `${Math.round((Math.abs(current - previous) / previous) * 100)}%` : "New";
  const label = previous ? `${up ? "Up" : "Down"} ${amount}` : "New, none";
  return `<p class="delta-row"><span class="delta ${up ? "up" : "down"}"><span aria-hidden="true">${up ? "▲" : "▼"}</span>
    <span class="visually-hidden">${label}</span><span aria-hidden="true">${amount}</span></span> ${previous ? against : `<span class="delta-period">no clicks in the ${escapeHtml(period)}</span>`}</p>`;
}

export function statTile({ label, value, note = "", delta = "", trend = "", href = "", text = false }) {
  const shown = escapeHtml(value);
  return `<div class="panel stat-tile">
    <p class="stat-label">${escapeHtml(label)}</p>
    <div class="stat-row">
      <p class="stat-value${text ? " is-text" : ""}">${href ? `<a href="${escapeHtml(href)}" data-route>${shown}</a>` : shown}</p>
      ${trend}
    </div>
    ${delta}
    ${note ? `<p class="stat-note">${escapeHtml(note)}</p>` : ""}
  </div>`;
}
