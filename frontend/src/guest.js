import { request, shortUrl } from "./api.js";
import { copyLink, safeDestination, showMessage } from "./ui.js";

export function bindGuestShortener(main, signal) {
  const form = main.querySelector("#guest-shorten");
  const input = form.elements.url;
  const button = form.querySelector("button");
  const errorMessage = form.querySelector("#guest-error");
  const result = main.querySelector(".guest-result");
  const link = result.querySelector("a");
  const copy = result.querySelector("[data-copy]");
  const status = main.querySelector("#guest-status");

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
    button.disabled = true;
    input.readOnly = true;
    status.textContent = "Creating your short link…";

    try {
      const data = await request("/links/guest", {
        method: "POST", body: { original_url: originalUrl }, signal,
      });
      if (signal.aborted) return;
      link.href = shortUrl(data.short_code);
      link.textContent = link.href;
      result.hidden = false;
      status.textContent = "Short link ready.";
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = "";
      let message = error.message;
      if (error.status === 429 && Number(error.retryAfter) > 0) {
        message = `Guest limit reached. Try again in ${error.retryAfter} seconds.`;
      } else if (error.status === 422) {
        input.setAttribute("aria-invalid", "true");
        message = "Enter a valid web address to shorten.";
      }
      showMessage(errorMessage, message);
    } finally {
      button.disabled = false;
      input.readOnly = false;
    }
  });
}
