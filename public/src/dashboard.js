import { request, shortUrl } from "./api.js";
import { copyButton, copyLink, errorPanel, escapeHtml, formatDate, icon, safeDestination, setBusy, showMessage } from "./ui.js";

function linkRow(link) {
  const address = escapeHtml(shortUrl(link.short_code));
  const destination = escapeHtml(link.original_url);
  const shortAddress = link.is_active
    ? `<a class="short-address" href="${address}" target="_blank" rel="noopener noreferrer">${address}</a>`
    : `<span class="short-address inactive-address">${address}</span>`;
  return `
    <tr data-link-id="${link.id}">
      <td><div class="link-cell">${shortAddress}<span class="destination" title="${destination}">${destination}</span></div></td>
      <td><span class="badge ${link.is_active ? "active" : "inactive"}">${link.is_active ? "Active" : "Inactive"}</span></td>
      <td class="created-cell"><span class="mobile-label">Created </span>${formatDate(link.created_at)}</td>
      <td>
        <div class="link-actions" aria-label="Actions for ${escapeHtml(link.short_code)}">
          <a class="button button-secondary" href="/links/${link.id}" data-route>${icon("chart")} Analytics</a>
          ${link.is_active ? copyButton() + '<button class="button button-quiet" type="button" data-deactivate>Deactivate</button>' : ""}
        </div>
      </td>
    </tr>`;
}

export function renderDashboard(main, { token, signal, expire, draft }) {
  main.innerHTML = `
    <section class="shell dashboard">
      <div class="page-heading">
        <h1>My Links</h1>
        <p>Create, share, and track your short links.</p>
      </div>
      <section class="panel shorten-panel" aria-labelledby="shorten-heading">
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
      <section class="links-section" aria-labelledby="links-heading">
        <div class="section-heading"><h2 id="links-heading">Your links</h2><span id="link-count" class="count" hidden></span></div>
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
  const list = main.querySelector("#link-list");
  const count = main.querySelector("#link-count");
  const result = main.querySelector("#new-link");
  const dialog = main.querySelector("dialog");
  const confirm = dialog.querySelector("[data-confirm]");
  const cancel = dialog.querySelector("[data-cancel]");
  const deactivateError = dialog.querySelector("#deactivate-error");
  let links = new Map();
  let inFlightUpdates = null;
  let pendingLink = null;
  let justCreated = null;
  let cooldownTimer;
  input.value = draft;
  signal.addEventListener("abort", () => clearTimeout(cooldownTimer), { once: true });

  function updateLink(link) {
    links.set(link.id, link);
    inFlightUpdates?.set(link.id, link);
    renderList();
  }

  function renderList() {
    count.hidden = false;
    count.textContent = `${links.size} ${links.size === 1 ? "link" : "links"}`;
    if (!links.size) {
      list.innerHTML = `<div class="panel empty-state"><span class="feature-icon">${icon("link")}</span>
        <h3>No links yet</h3><p>Enter a destination above to create your first short link.</p>
        <button class="button button-secondary" type="button" data-focus-url>Create a link</button>
      </div>`;
      return;
    }
    const ordered = [...links.values()].sort((left, right) =>
      right.created_at.localeCompare(left.created_at) || right.id - left.id);
    list.innerHTML = `<div class="panel table-panel"><table class="link-table">
      <thead><tr><th scope="col">Link</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
      <tbody>${ordered.map(linkRow).join("")}</tbody>
    </table></div>`;
  }

  async function loadLinks() {
    inFlightUpdates = new Map();
    list.innerHTML = '<div class="panel empty-state"><p role="status">Loading links…</p></div>';
    try {
      const loaded = await request("/links/", { token, signal });
      if (signal.aborted) return;
      links = new Map(loaded.map((link) => [link.id, link]));
      for (const [id, link] of inFlightUpdates) links.set(id, link);
      renderList();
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
      ${copyButton()}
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

  main.querySelector(".dashboard").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.matches("[data-focus-url]")) input.focus();
    if (button.matches("[data-retry]")) loadLinks();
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

  loadLinks();
}
