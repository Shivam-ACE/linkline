import { request, shortUrl } from "./api.js";
import { errorPanel, escapeHtml, formatDate, icon } from "./ui.js";

function clickRows(clicks) {
  return clicks.map((click) => `<tr>
    <td>${formatDate(click.clicked_at, true)}</td>
    <td class="referrer">${click.referer ? escapeHtml(click.referer) : '<span class="muted">No referrer</span>'}</td>
  </tr>`).join("");
}

export function renderAnalytics(main, id, { token, signal, expire }) {
  main.innerHTML = `
    <section class="shell analytics">
      <a class="back-link" href="/dashboard" data-route>${icon("back")} My Links</a>
      <div class="page-heading"><h1>Link analytics</h1></div>
      <div id="analytics-content"></div>
    </section>`;
  const content = main.querySelector("#analytics-content");

  async function loadStats() {
    content.innerHTML = '<div class="panel empty-state"><p role="status">Loading analytics…</p></div>';
    try {
      const stats = await request(`/links/${id}/stats`, { token, signal });
      if (signal.aborted) return;
      const address = shortUrl(stats.short_code);
      content.innerHTML = `
        <div class="analytics-summary">
          <div class="panel metric">
            <span class="feature-icon">${icon("chart")}</span>
            <div><h2>Total clicks</h2><strong>${new Intl.NumberFormat().format(stats.total_clicks)}</strong></div>
          </div>
          <div class="panel analytics-link">
            <div>
              <h2>Short link</h2>
              <p class="short-address">${escapeHtml(address)}</p>
              <p class="destination" title="${escapeHtml(stats.original_url)}">${escapeHtml(stats.original_url)}</p>
            </div>
          </div>
        </div>
        <section class="links-section" aria-labelledby="clicks-heading">
          <div class="section-heading"><h2 id="clicks-heading">Recent clicks</h2></div>
          ${stats.clicks.length
            ? `<div class="panel table-panel"><table class="activity-table"><thead><tr><th scope="col">Time</th><th scope="col">Referrer</th></tr></thead>
              <tbody>${clickRows(stats.clicks.slice(0, 25))}</tbody></table></div>`
            : '<div class="panel empty-state"><h3>No clicks yet</h3><p>Click activity will appear here after someone opens this short link.</p></div>'}
        </section>`;
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) return expire();
      if (error.status === 404) {
        content.innerHTML = errorPanel("This link couldn’t be found.", '<a class="button button-secondary" href="/dashboard" data-route>Back to My Links</a>');
      } else {
        content.innerHTML = errorPanel(error.message, '<button class="button button-secondary" type="button">Try again</button>');
        content.querySelector("button").addEventListener("click", loadStats);
      }
    }
  }

  loadStats();
}
