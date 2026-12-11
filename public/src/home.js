import { request, shortUrl } from "./api.js";
import { copyLink, safeDestination, setBusy, showMessage } from "./ui.js";

// The homepage form creates a guest link, or an account link with analytics when signed in.
export function bindHomeShortener(main, { token, signal, expire }) {
  const form = main.querySelector("#home-shorten");
  const input = form.elements.url;
  const button = form.querySelector("button");
  const errorMessage = form.querySelector("#home-error");
  const result = main.querySelector(".home-result");
  const link = result.querySelector("#home-link");
  const analytics = result.querySelector("#home-analytics");
  const copy = result.querySelector("[data-copy]");
  const status = main.querySelector("#home-status");

  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    showMessage(errorMessage, "");
  });

  copy.addEventListener("click", () => copyLink(copy, link.href, status));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    showMessage(errorMessage, "");

    const originalUrl = safeDestination(input.value.trim());
    if (!originalUrl) {
      input.setAttribute("aria-invalid", "true");
      showMessage(errorMessage, "Enter a full address starting with http:// or https://.");
      input.focus();
      return;
    }

    result.hidden = true;
    setBusy(button, true, "Shortening…");
    input.readOnly = true;
    status.textContent = "Creating your short link…";

    try {
      const data = await request(token ? "/links/" : "/links/guest", {
        method: "POST", token, body: { original_url: originalUrl }, signal,
      });
      if (signal.aborted) return;
      link.href = shortUrl(data.short_code);
      link.textContent = link.href;
      if (analytics) analytics.href = `/links/${data.id}`;
      result.hidden = false;
      status.textContent = "Short link ready.";
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401 && token) return expire(input.value);
      status.textContent = "";
      let message = error.message;
      if (error.status === 429 && Number(error.retryAfter) > 0) {
        message = token
          ? `Too many requests. Try again in ${error.retryAfter} seconds.`
          : `Guest limit reached. Try again in ${error.retryAfter} seconds.`;
      } else if (error.status === 422) {
        input.setAttribute("aria-invalid", "true");
        message = "Enter a valid web address to shorten.";
      }
      showMessage(errorMessage, message);
    } finally {
      setBusy(button, false);
      input.readOnly = false;
    }
  });
}
