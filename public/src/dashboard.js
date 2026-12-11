import { displayShortUrl, request, shortUrl } from "./api.js";
import { columnChart, deltaBadge, sparkline, statTile } from "./charts.js";
import {
  copyButton, copyLink, destinationHost, errorPanel, escapeHtml, formatCount, formatDate, icon,
  safeDestination, setBusy, showMessage,
} from "./ui.js";

const ACTIVITY_DAYS = 30;

function linkRow(link, maxClicks) {
  const address = escapeHtml(shortUrl(link.short_code));
  const label = escapeHtml(displayShortUrl(link.short_code));
  const host = destinationHost(link.original_url);
  const path = link.original_url.replace(/^https?:\/\/[^/]+/i, "");
  const share = maxClicks ? Math.max(3, Math.round((link.click_count / maxClicks) * 100)) : 0;
  const shortAddress = link.is_active
    ? `<a class="short-address" href="${address}" target="_blank" rel="noopener noreferrer">${label}</a>`
    : `<span class="short-address inactive-address">${label}</span>`;
  return `
    <li class="link-row${link.is_active ? "" : " is-inactive"}" data-link-id="${link.id}">
      <span class="link-avatar" aria-hidden="true">${escapeHtml((host.charAt(0) || "?").toUpperCase())}</span>
      <div class="link-main">
        <div class="link-title">${shortAddress}
          <span class="badge ${link.is_active ? "active" : "inactive"}">${link.is_active ? "Active" : "Inactive"}</span></div>
        <span class="destination" title="${escapeHtml(link.original_url)}"><strong>${escapeHtml(host)}</strong>${escapeHtml(path)}</span>
        <span class="link-meta">Created ${formatDate(link.created_at)}</span>
      </div>
      <div class="link-clicks">
        <p><strong>${formatCount(link.click_count)}</strong> ${link.click_count === 1 ? "click" : "clicks"}</p>
        <span class="meter" aria-hidden="true"><span style="width: ${share}%"></span></span>
        <p class="link-week">${link.clicks_7d ? `${formatCount(link.clicks_7d)} this week` : "None this week"}</p>
      </div>
      <div class="link-actions" aria-label="Actions for ${label}">
        <a class="button button-secondary" href="/links/${link.id}" data-route>${icon("chart")} Analytics</a>
        ${link.is_active ? copyButton() + '<button class="button button-quiet" type="button" data-deactivate>Deactivate</button>' : ""}
      </div>
    </li>`;
}

export function renderDashboard(main, { token, signal, expire, draft }) {
  main.innerHTML = `
    <div class="page-band">
      <div class="shell">
        <div class="page-heading">
          <p class="eyebrow">Dashboard</p>
          <h1>My Links</h1>
          <p>Create, share, and track your short links.</p>
        </div>
      </div>
    </div>
    <section class="shell dashboard">
      <section class="panel shorten-panel create-card" aria-labelledby="shorten-heading">
        <div class="panel-heading">
          <span class="feature-icon">${icon("link")}</span>
          <h2 id="shorten-heading">Create a short link</h2>
        </div>
        <form id="shorten-form">
          <label for="destination-url">Destination URL</label>
          <div class="shorten-field">
            <input name="url" id="destination-url" inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://example.com/your-long-url" required aria-describedby="create-error">
            <button class="button button-primary" type="submit">Shorten URL ${icon("arrow")}</button>
          </div>
          <p class="message error" id="create-error" role="alert" hidden></p>
        </form>
        <div id="new-link" aria-live="polite"></div>
        <p class="message" id="dashboard-status" role="status"></p>
      </section>
      <section class="stat-grid" id="overview" aria-label="Overview"></section>
      <section class="panel chart-card" aria-labelledby="activity-heading">
        <div class="card-heading">
          <h2 id="activity-heading">Clicks per day</h2>
          <p>All your links, last ${ACTIVITY_DAYS} days</p>
        </div>
        <div id="activity-chart" class="chart"><p class="chart-loading" role="status">Loading activity…</p></div>
      </section>
      <section class="links-section" aria-labelledby="links-heading">
        <div class="section-heading"><h2 id="links-heading">Your links</h2><span id="link-count" class="count" hidden></span></div>
        <div class="list-toolbar" hidden>
          <label class="search-field"><span class="visually-hidden">Search links</span>
            <input type="search" id="link-search" placeholder="Search links or destinations" autocomplete="off" spellcheck="false"></label>
          <div class="segmented" role="group" aria-label="Show">
            <button type="button" data-filter="all" aria-pressed="true">All</button>
            <button type="button" data-filter="active" aria-pressed="false">Active</button>
            <button type="button" data-filter="inactive" aria-pressed="false">Inactive</button>
          </div>
          <label class="sort-field">Sort by
            <select id="link-sort"><option value="newest">Newest</option><option value="clicks">Most clicks</option></select></label>
        </div>
        <div id="link-list"></div>
      </section>
      <dialog class="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-description">
        <h2 id="confirm-title">Deactivate this link?</h2>
        <p id="confirm-description">The short link will stop redirecting. You can still see its click history.</p>
        <p class="message error" id="deactivate-error" role="alert" hidden></p>
        <div class="dialog-actions">
          <button class="button button-secondary" type="button" data-cancel autofocus>Cancel</button>
          <button class="button button-danger" type="button" data-confirm>Deactivate link</button>
        </div>
      </dialog>
    </section>`;

  const form = main.querySelector("#shorten-form");
  const input = form.elements.url;
  const submit = form.querySelector("button");
  const createError = main.querySelector("#create-error");
  const status = main.querySelector("#dashboard-status");
  const overview = main.querySelector("#overview");
  const chart = main.querySelector("#activity-chart");
  const list = main.querySelector("#link-list");
  const count = main.querySelector("#link-count");
  const toolbar = main.querySelector(".list-toolbar");
  const search = main.querySelector("#link-search");
  const sort = main.querySelector("#link-sort");
  const result = main.querySelector("#new-link");
  const dialog = main.querySelector("dialog");
  const confirm = dialog.querySelector("[data-confirm]");
  const cancel = dialog.querySelector("[data-cancel]");
  const deactivateError = dialog.querySelector("#deactivate-error");
  let links = new Map();
  let linksLoaded = false;
  let activity = null;
  let inFlightUpdates = null;
  let pendingLink = null;
  let justCreated = null;
  let cooldownTimer;
  let filter = "all";
  input.value = draft;
  signal.addEventListener("abort", () => clearTimeout(cooldownTimer), { once: true });

  function updateLink(link) {
    // Create and deactivate responses don't carry click counts; keep the ones we have.
    const known = links.get(link.id);
    const merged = known ? { ...link, click_count: known.click_count, clicks_7d: known.clicks_7d } : link;
    links.set(link.id, merged);
    inFlightUpdates?.set(link.id, merged);
    renderList();
    renderOverview();
  }

  function renderOverview() {
    const all = [...links.values()];
    const total = all.reduce((sum, link) => sum + link.click_count, 0);
    const active = all.filter((link) => link.is_active).length;
    const top = all.reduce((best, link) => (link.click_count > (best?.click_count ?? 0) ? link : best), null);
    const daily = activity?.daily;
    const lastWeek = daily ? daily.slice(-7).reduce((sum, day) => sum + day.clicks, 0) : null;
    const weekBefore = daily ? daily.slice(-14, -7).reduce((sum, day) => sum + day.clicks, 0) : null;
    const pending = linksLoaded ? "" : "Loading…";
    overview.innerHTML = [
      statTile({
        label: "Clicks, last 7 days", value: lastWeek === null ? "—" : formatCount(lastWeek),
        delta: daily ? deltaBadge(lastWeek, weekBefore, "previous 7 days") : "",
        trend: daily ? sparkline(daily.slice(-14).map((day) => day.clicks)) : "",
        note: daily ? "" : "Loading…",
      }),
      statTile({ label: "Total clicks", value: linksLoaded ? formatCount(total) : "—", note: pending || "All time, across your links" }),
      statTile({
        label: "Active links", value: linksLoaded ? formatCount(active) : "—",
        note: pending || `of ${formatCount(all.length)} ${all.length === 1 ? "link" : "links"}`,
      }),
      statTile({
        label: "Top link", text: true, value: top ? displayShortUrl(top.short_code) : "—",
        href: top ? `/links/${top.id}` : "",
        note: pending || (top ? `${formatCount(top.click_count)} ${top.click_count === 1 ? "click" : "clicks"}` : "No clicks yet"),
      }),
    ].join("");
  }

  function visibleLinks() {
    const query = search.value.trim().toLowerCase();
    return [...links.values()]
      .filter((link) => filter === "all" || link.is_active === (filter === "active"))
      .filter((link) => !query || displayShortUrl(link.short_code).toLowerCase().includes(query)
        || link.original_url.toLowerCase().includes(query))
      .sort((left, right) => (sort.value === "clicks" ? right.click_count - left.click_count : 0)
        || right.created_at.localeCompare(left.created_at) || right.id - left.id);
  }

  function renderList() {
    count.hidden = false;
    count.textContent = `${links.size} ${links.size === 1 ? "link" : "links"}`;
    toolbar.hidden = !links.size;
    if (!links.size) {
      list.innerHTML = `<div class="panel empty-state"><span class="feature-icon">${icon("link")}</span>
        <h3>No links yet</h3><p>Enter a destination above to create your first short link.</p>
        <button class="button button-secondary" type="button" data-focus-url>Create a link</button>
      </div>`;
      return;
    }
    const shown = visibleLinks();
    if (!shown.length) {
      list.innerHTML = `<div class="panel empty-state"><h3>No matching links</h3>
        <p>Try another search or show all links.</p>
        <button class="button button-secondary" type="button" data-clear-filters>Show all links</button></div>`;
      return;
    }
    const maxClicks = Math.max(...[...links.values()].map((link) => link.click_count));
    list.innerHTML = `<ul class="panel link-list">${shown.map((link) => linkRow(link, maxClicks)).join("")}</ul>`;
  }

  function setFilter(value) {
    filter = value;
    toolbar.querySelectorAll("[data-filter]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.filter === value));
    });
    renderList();
  }

  async function loadLinks() {
    inFlightUpdates = new Map();
    list.innerHTML = '<div class="panel empty-state"><p role="status">Loading links…</p></div>';
    try {
      const loaded = await request("/links/", { token, signal });
      if (signal.aborted) return;
      links = new Map(loaded.map((link) => [link.id, link]));
      for (const [id, link] of inFlightUpdates) links.set(id, { ...link, ...links.get(id), is_active: link.is_active });
      linksLoaded = true;
      renderList();
      renderOverview();
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) return expire(input.value);
      if (links.size) {
        status.textContent = "Couldn’t refresh your links. Reload the page to try again.";
      } else {
        list.innerHTML = errorPanel(error.message, '<button class="button button-secondary" type="button" data-retry>Try again</button>');
      }
    } finally {
      inFlightUpdates = null;
    }
  }

  async function loadActivity() {
    try {
      activity = await request(`/links/activity?days=${ACTIVITY_DAYS}`, { token, signal });
      if (signal.aborted) return;
      columnChart(chart, activity.daily, { title: `Clicks per day across all links, last ${ACTIVITY_DAYS} days`, signal });
      renderOverview();
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) return expire(input.value);
      chart.innerHTML = `<div class="chart-error"><p role="alert">${escapeHtml(error.message)}</p>
        <button class="button button-secondary" type="button" data-retry-activity>Try again</button></div>`;
    }
  }

  function startCooldown(retryAfter) {
    const seconds = Math.max(1, Number.parseInt(retryAfter, 10) || 60);
    const availableAt = Date.now() + seconds * 1000;
    function updateCountdown() {
      const remaining = Math.ceil((availableAt - Date.now()) / 1000);
      submit.disabled = remaining > 0;
      if (remaining <= 0) {
        showMessage(createError, "You can shorten a link now.");
        return;
      }
      showMessage(createError, `Too many requests. Try again in ${remaining}s.`);
      cooldownTimer = setTimeout(updateCountdown, 1000);
    }
    updateCountdown();
  }

  function renderCreated(link) {
    if (!link) {
      result.replaceChildren();
      return;
    }
    const address = escapeHtml(shortUrl(link.short_code));
    result.innerHTML = `<div class="created-link">
      <div><span>Short link ready</span><a href="${address}" target="_blank" rel="noopener noreferrer">${address}</a></div>
      <div class="created-actions">${copyButton()}
        <a class="button button-secondary" href="/links/${link.id}" data-route>${icon("chart")} Analytics</a></div>
    </div>`;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const url = input.value.trim();
    if (submit.disabled) return;
    if (!safeDestination(url) || !/^https?:\/\//i.test(url)) {
      showMessage(createError, "Enter a full URL starting with https:// or http://.");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }

    setBusy(submit, true, "Shortening…");
    input.readOnly = true;
    input.removeAttribute("aria-invalid");
    showMessage(createError, "");
    status.textContent = "";
    let limited = false;
    try {
      const link = await request("/links/", { method: "POST", token, body: { original_url: url }, signal });
      if (signal.aborted) return;
      updateLink(link);
      justCreated = link;
      renderCreated(link);
      input.value = "";
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) return expire(input.value);
      limited = error.status === 429;
      if (limited) startCooldown(error.retryAfter);
      else {
        if (error.status === 422) input.setAttribute("aria-invalid", "true");
        showMessage(createError, error.status === 422 ? "Use a valid HTTP or HTTPS destination URL." : error.message);
      }
    } finally {
      input.readOnly = false;
      setBusy(submit, false);
      // The rate-limit countdown re-enables the button when it ends.
      if (limited) submit.disabled = true;
    }
  });

  input.addEventListener("input", () => {
    if (input.hasAttribute("aria-invalid")) {
      input.removeAttribute("aria-invalid");
      showMessage(createError, "");
    }
  });
  search.addEventListener("input", renderList);
  sort.addEventListener("change", renderList);

  main.querySelector(".dashboard").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.matches("[data-focus-url]")) input.focus();
    if (button.matches("[data-retry]")) loadLinks();
    if (button.matches("[data-retry-activity]")) {
      chart.innerHTML = '<p class="chart-loading" role="status">Loading activity…</p>';
      loadActivity();
    }
    if (button.matches("[data-filter]")) setFilter(button.dataset.filter);
    if (button.matches("[data-clear-filters]")) {
      search.value = "";
      setFilter("all");
    }
    const row = button.closest("[data-link-id]");
    const link = row ? links.get(Number(row.dataset.linkId)) : justCreated;
    if (button.matches("[data-copy]") && link?.is_active) copyLink(button, shortUrl(link.short_code), status);
    if (button.matches("[data-deactivate]") && link?.is_active) {
      pendingLink = link;
      showMessage(deactivateError, "");
      dialog.showModal();
    }
  });

  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (confirm.disabled) event.preventDefault();
  });
  confirm.addEventListener("click", async () => {
    if (confirm.disabled || !pendingLink) return;
    confirm.disabled = true;
    cancel.disabled = true;
    showMessage(deactivateError, "");
    try {
      const updated = await request(`/links/${pendingLink.id}/deactivate`, { method: "PATCH", token, signal });
      if (signal.aborted) return;
      dialog.close();
      updateLink(updated);
      if (justCreated?.id === updated.id) {
        justCreated = null;
        renderCreated(null);
      }
      list.querySelector(`[data-link-id="${updated.id}"] a[data-route]`)?.focus();
      status.textContent = "Short link deactivated.";
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) return expire(input.value);
      showMessage(deactivateError, error.status === 404 ? "This link is no longer available." : error.message);
    } finally {
      confirm.disabled = false;
      cancel.disabled = false;
    }
  });

  renderOverview();
  loadLinks();
  loadActivity();
}
