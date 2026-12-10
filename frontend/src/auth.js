import { request } from "./api.js";
import { authPage } from "./pages.js";
import { errorPanel, escapeHtml, showMessage } from "./ui.js";

const googleFlowKey = "linkline.google-flow";
const passwordResetKey = "linkline.password-reset";

function bindForm(form, signal, submit) {
  const button = form.querySelector("button[type=submit]");
  const errorMessage = form.querySelector("[role=alert]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    showMessage(errorMessage, "");
    try {
      await submit(form.elements);
    } catch (error) {
      if (!signal.aborted) {
        showMessage(errorMessage, error.status === 422 ? "Check the information you entered and try again." : error.message);
      }
    } finally {
      button.disabled = false;
    }
  });
}

export function renderAuth(main, { registering, expired, signal, onSession, onGoogle }) {
  main.innerHTML = authPage(registering, !registering && expired);
  const form = main.querySelector("#auth-form");
  const submit = form.querySelector("button[type=submit]");
  const googleButton = main.querySelector("#google-sign-in");
  const googleError = main.querySelector("#google-error");

  bindForm(form, signal, async (fields) => {
    googleButton.disabled = true;
    const body = { email: fields.email.value.trim(), password: fields.password.value };
    try {
      if (registering) await request("/auth/register", { method: "POST", body, signal });
      const login = await request("/auth/login", { method: "POST", body, signal });
      await onSession(login, signal);
    } finally {
      googleButton.disabled = false;
    }
  });
  googleButton.addEventListener("click", async () => {
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await onGoogle(googleButton, googleError);
    } finally {
      submit.disabled = false;
    }
  });
}

export function renderForgotPassword(main, signal) {
  main.innerHTML = `
    <section class="shell auth-wrap">
      <div class="panel auth-card">
        <h1>Forgot password?</h1>
        <p class="auth-description">Enter your account email to request a reset link.</p>
        <form>
          <div class="field">
            <label for="reset-email">Email</label>
            <input id="reset-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <p class="message error" role="alert" hidden></p>
          <p class="notice" role="status" hidden></p>
          <button class="button button-primary" type="submit">Send reset link</button>
        </form>
        <p class="auth-alternate"><a href="/login" data-route>Back to sign in</a></p>
      </div>
    </section>`;
  const form = main.querySelector("form");
  const message = form.querySelector("[role=status]");
  bindForm(form, signal, async (fields) => {
    showMessage(message, "");
    const result = await request("/auth/password/forgot", {
      method: "POST", body: { email: fields.email.value.trim() }, signal,
    });
    if (!signal.aborted) showMessage(message, result.message);
  });
}

function passwordForm(main, { title, description, button, existing = false, back, signal, onSubmit }) {
  const backLabel = back === "/dashboard" ? "Back to My Links" : "Back to sign in";
  main.innerHTML = `
    <section class="shell auth-wrap">
      <div class="panel auth-card">
        <h1>${title}</h1>
        <p class="auth-description">${escapeHtml(description)}</p>
        <form>
          <div class="field">
            <label for="action-password">${existing ? "Linkline password" : "New password"}</label>
            <input id="action-password" name="password" type="password" autocomplete="${existing ? "current-password" : "new-password"}" minlength="8" required>
          </div>
          ${existing ? "" : `<div class="field">
            <label for="confirm-password">Confirm password</label>
            <input id="confirm-password" name="confirmation" type="password" autocomplete="new-password" minlength="8" required>
            <p class="hint">Use at least 8 characters.</p>
          </div>`}
          <p class="message error" role="alert" hidden></p>
          <button class="button button-primary" type="submit">${button}</button>
        </form>
        <p class="auth-alternate"><a href="${back}" data-route>${backLabel}</a></p>
      </div>
    </section>`;
  bindForm(main.querySelector("form"), signal, async (fields) => {
    const password = fields.password.value;
    if (!existing && fields.confirmation.value !== password) throw new Error("The passwords must match.");
    await onSubmit(password);
  });
}

export function renderPasswordReset(main, { signal, onSession }) {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (fragment.has("token")) {
    sessionStorage.setItem(passwordResetKey, fragment.get("token"));
    history.replaceState(null, "", window.location.pathname);
  }
  const token = sessionStorage.getItem(passwordResetKey);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    sessionStorage.removeItem(passwordResetKey);
    main.innerHTML = `<section class="shell auth-wrap">${errorPanel("Open the password reset link from your email.", '<a class="button button-secondary" href="/forgot-password" data-route>Request a reset link</a>')}</section>`;
    return;
  }
  passwordForm(main, {
    title: "Reset your password", description: "Choose a new password for your Linkline account.",
    button: "Reset password", back: "/login", signal,
    async onSubmit(password) {
      const login = await request("/auth/password/reset", { method: "POST", body: { token, password }, signal });
      sessionStorage.removeItem(passwordResetKey);
      await onSession(login, signal, { returnTo: "/dashboard", notice: "Your password has been reset." });
    },
  });
}

export async function beginGoogle(button, message, { setPassword, token, signal, returnTo, draft }) {
  if (button.disabled) return;
  button.disabled = true;
  showMessage(message, "");
  try {
    const endpoint = setPassword ? "/auth/google/password/start" : "/auth/google/start";
    const flow = await request(endpoint, { method: "POST", token: setPassword ? token : undefined, signal });
    if (signal.aborted) return;
    const authorization = new URL(flow.authorization_url);
    const redirect = new URL(authorization.searchParams.get("redirect_uri"));
    if (redirect.origin !== window.location.origin) {
      showMessage(message, "Open Linkline at " + redirect.origin + " to continue with Google.");
      return;
    }
    sessionStorage.setItem(googleFlowKey, JSON.stringify({
      state: flow.state, flowToken: flow.flow_token, setPassword, returnTo, draft,
    }));
    window.location.assign(authorization.href);
  } catch (error) {
    if (!signal.aborted) showMessage(message, error.message);
  } finally {
    button.disabled = false;
  }
}

export async function renderGoogleCallback(main, { token, signal, onSession }) {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const stored = sessionStorage.getItem(googleFlowKey);
  sessionStorage.removeItem(googleFlowKey);
  history.replaceState(null, "", window.location.pathname);
  main.innerHTML = '<p class="initial-status" role="status">Finishing Google sign-in…</p>';
  let flow;
  try {
    flow = stored ? JSON.parse(stored) : null;
    if (!flow || flow.state !== params.get("state")) {
      throw new Error("Start Google sign-in again to get a fresh session.");
    }
    if (!code) throw new Error("Google sign-in was cancelled. You can try again.");
    const result = await request("/auth/google/finish", {
      method: "POST", token: flow.setPassword ? token : undefined, signal,
      body: { code, state: flow.state, flow_token: flow.flowToken },
    });
    if (signal.aborted) return;
    if (result.access_token) {
      await onSession(result, signal, flow);
      return;
    }
    const linking = result.action === "link_google";
    passwordForm(main, {
      title: linking ? "Connect Google" : "Set your Linkline password",
      description: linking
        ? "Enter the Linkline password for " + result.email + " to connect your Google account."
        : "Choose a password for " + result.email + " to sign in with email and password.",
      button: linking ? "Connect Google and sign in" : "Save password",
      existing: linking, back: linking ? "/login" : "/dashboard", signal,
      async onSubmit(password) {
        const login = await request(linking ? "/auth/google/link" : "/auth/password/set", {
          method: "POST", body: { challenge: result.challenge, password }, signal,
        });
        const notice = linking ? "Google is connected to your account." : "Your Linkline password has been saved.";
        await onSession(login, signal, { ...flow, notice });
      },
    });
  } catch (error) {
    if (signal.aborted) return;
    const action = flow?.setPassword
      ? '<a class="button button-secondary" href="/dashboard" data-route>Back to My Links</a>'
      : '<a class="button button-secondary" href="/login" data-route>Back to sign in</a>';
    main.innerHTML = `<section class="shell auth-wrap">${errorPanel(error.message, action)}</section>`;
  }
}
