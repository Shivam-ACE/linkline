import { displayShortUrl, request, shortUrl } from "./api.js";
import { barList, columnChart, deltaBadge, statTile } from "./charts.js";
import {
  copyButton, copyLink, destinationHost, errorPanel, escapeHtml, formatCount, formatDate, icon,
  relativeTime, safeDestination,
} from "./ui.js";

const RANGES = [7, 30, 90];

const VISIBLE_CLICKS = 10;

function clickRows(clicks) {
  return clicks.map((click, index) => `<tr${index >= VISIBLE_CLICKS ? ' class="is-extra"' : ""}>
    <td title="${escapeHtml(formatDate(click.clicked_at, true))}">${escapeHtml(relativeTime(click.clicked_at))}</td>
    <td class="referrer">${click.source === "Direct" ? '<span class="muted">Direct</span>' : escapeHtml(click.source)}</td>
    <td>${escapeHtml(click.device)}<span class="muted"> · ${escapeHtml(click.browser)}</span></td>
  </tr>`).join("");
}

function headingMarkup(stats) {
  const destination = safeDestination(stats.original_url);
  const host = destinationHost(stats.original_url);
  return `
    <p class="eyebrow">Link analytics</p>
    <h1 class="analytics-title">${escapeHtml(displayShortUrl(stats.short_code))}</h1>
    <p class="analytics-destination">
      <span class="link-avatar" aria-hidden="true">${escapeHtml((host.charAt(0) || "?").toUpperCase())}</span>
      ${destination
        ? `<a href="${escapeHtml(destination)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(stats.original_url)}">${escapeHtml(stats.original_url)}</a>`
        : `<span>${escapeHtml(stats.original_url)}</span>`}
    </p>
    <div class="analytics-meta">
      <span class="badge ${stats.is_active ? "active" : "inactive"}">${stats.is_active ? "Active" : "Inactive"}</span>
      <span>Created ${formatDate(stats.created_at)}</span>
      ${stats.is_active ? copyButton() : ""}
    </div>`;
}

function contentMarkup(stats) {
  const period = `previous ${stats.days} days`;
  const topSource = stats.referrers[0];
  const share = topSource && stats.clicks_in_range ? Math.round((topSource.clicks / stats.clicks_in_range) * 100) : 0;
  return `
    <section class="stat-grid" aria-label="Summary">
      ${statTile({
        label: `Clicks, last ${stats.days} days`, value: formatCount(stats.clicks_in_range),
        delta: deltaBadge(stats.clicks_in_range, stats.clicks_previous, period),
      })}
      ${statTile({ label: "All-time clicks", value: formatCount(stats.total_clicks), note: `Since ${formatDate(stats.created_at)}` })}
      ${statTile({ label: "Unique visitors", value: formatCount(stats.unique_visitors), note: "Estimated from IP addresses" })}
      ${statTile({
        label: "Top source", text: true, value: topSource ? topSource.name : "—",
        note: topSource ? `${share}% of clicks` : "No clicks in this period",
      })}
    </section>
    <section class="panel chart-card" aria-labelledby="daily-heading">
      <div class="card-heading">
        <h2 id="daily-heading">Clicks per day</h2>
        <p>Last ${stats.days} days</p>
      </div>
      <div id="daily-chart" class="chart"></div>
    </section>
    <div class="breakdown-grid">
      <section class="panel breakdown-card" aria-labelledby="sources-heading">
        <h2 id="sources-heading">Sources</h2><p>Where visitors came from</p>
        ${barList(stats.referrers)}
      </section>
      <section class="panel breakdown-card" aria-labelledby="devices-heading">
        <h2 id="devices-heading">Devices</h2><p>What visitors used</p>
        ${barList(stats.devices)}
      </section>
      <section class="panel breakdown-card" aria-labelledby="browsers-heading">
        <h2 id="browsers-heading">Browsers</h2><p>Which browser opened the link</p>
        ${barList(stats.browsers)}
      </section>
    </div>
    <section class="links-section" aria-labelledby="clicks-heading">
      <div class="section-heading"><h2 id="clicks-heading">Latest clicks</h2></div>
      ${stats.clicks.length
        ? `<div class="panel table-panel"><table class="activity-table">
            <thead><tr><th scope="col">When</th><th scope="col">Source</th><th scope="col">Device</th></tr></thead>
            <tbody>${clickRows(stats.clicks)}</tbody></table>
            ${stats.clicks.length > VISIBLE_CLICKS ? `<div class="table-more"><button class="button button-secondary" type="button" data-more-clicks aria-expanded="false">Show ${stats.clicks.length - VISIBLE_CLICKS} more</button></div>` : ""}</div>`
        : '<div class="panel empty-state"><h3>No clicks yet</h3><p>Click activity will appear here after someone opens this short link.</p></div>'}
    </section>`;
}

export function renderAnalytics(main, id, { token, signal, expire }) {
  let days = 30;
  let loaded = null;
  let current = null;
  main.innerHTML = `
    <div class="page-band compact">
      <div class="shell">
        <a class="back-link" href="/dashboard" data-route>${icon("back")} My Links</a>
        <div class="page-heading analytics-heading" id="analytics-heading">
          <p class="eyebrow">Link analytics</p>
          <h1>Loading…</h1>
        </div>
      </div>
    </div>
    <section class="shell analytics">
      <div class="range-row segmented" role="group" aria-label="Date range">
        ${RANGES.map((range) => `<button type="button" data-days="${range}" aria-pressed="${range === days}">Last ${range} days</button>`).join("")}
      </div>
      <div id="analytics-content"></div>
      <p class="message" id="analytics-status" role="status"></p>
    </section>`;
  const heading = main.querySelector("#analytics-heading");
  const content = main.querySelector("#analytics-content");
  const status = main.querySelector("#analytics-status");
  const ranges = main.querySelector(".range-row");

  async function loadStats() {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const stop = () => controller.abort();
    signal.addEventListener("abort", stop, { once: true });
    status.textContent = "";
    if (loaded) {
      // Keep the current view, dimmed, while the new range loads.
      content.classList.add("is-refreshing");
      content.setAttribute("aria-busy", "true");
    } else {
      content.innerHTML = '<div class="panel empty-state"><p role="status">Loading analytics…</p></div>';
    }
    try {
      const stats = await request(`/links/${id}/stats?days=${days}`, { token, signal: controller.signal });
      if (controller.signal.aborted) return;
      loaded = stats;
      heading.innerHTML = headingMarkup(stats);
      content.innerHTML = contentMarkup(stats);
      columnChart(content.querySelector("#daily-chart"), stats.daily, {
        title: `Clicks per day, last ${stats.days} days`, signal: controller.signal,
      });
      document.title = `${displayShortUrl(stats.short_code)} analytics | Linkline`;
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 401) return expire();
      if (error.status === 404) {
        content.innerHTML = errorPanel("This link couldn’t be found.", '<a class="button button-secondary" href="/dashboard" data-route>Back to My Links</a>');
        heading.querySelector("h1").textContent = "Link not found";
      } else if (loaded) {
        status.textContent = `${error.message} Showing the previous range.`;
      } else {
        content.innerHTML = errorPanel(error.message, '<button class="button button-secondary" type="button" data-retry>Try again</button>');
      }
    } finally {
      signal.removeEventListener("abort", stop);
      if (current === controller) {
        content.classList.remove("is-refreshing");
        content.removeAttribute("aria-busy");
      }
    }
  }

  ranges.addEventListener("click", (event) => {
    const button = event.target.closest("[data-days]");
    if (!button || Number(button.dataset.days) === days) return;
    days = Number(button.dataset.days);
    ranges.querySelectorAll("[data-days]").forEach((option) => {
      option.setAttribute("aria-pressed", String(option === button));
    });
    loadStats();
  });
  content.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) loadStats();
    const more = event.target.closest("[data-more-clicks]");
    if (more) {
      const table = content.querySelector(".activity-table");
      const expanded = table.classList.toggle("show-all");
      more.setAttribute("aria-expanded", String(expanded));
      more.textContent = expanded ? "Show fewer" : `Show ${table.querySelectorAll(".is-extra").length} more`;
    }
  });
  heading.addEventListener("click", (event) => {
    const button = event.target.closest("[data-copy]");
    if (button && loaded) copyLink(button, shortUrl(loaded.short_code), status);
  });

  loadStats();
}
