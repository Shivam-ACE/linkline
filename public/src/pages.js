import { copyButton, icon } from "./ui.js";

export function homePage(signedIn) {
  return `
    <section class="shell hero">
      <div class="hero-copy">
        <h1>Make long links<br class="desktop-break"> <em>short.</em></h1>
        <p>${signedIn ? "Shorten a link here. It’s saved to My Links with click analytics." : "Shorten a web address and share it without an account."}</p>
        <div class="hero-actions">
          <a class="button ${signedIn ? "button-primary" : "button-secondary"}" href="${signedIn ? "/dashboard" : "/register"}" data-route>
            ${signedIn ? "Go to My Links" : "Create account"} ${icon("arrow")}
          </a>
          ${signedIn ? "" : '<a class="button button-secondary" href="/login" data-route>Sign in</a>'}
        </div>
      </div>
      <div class="panel shorten-panel home-panel">
        <form id="home-shorten" novalidate>
          <label for="home-url">Destination URL</label>
          <div class="shorten-field">
            <input id="home-url" name="url" type="url" placeholder="https://example.com" required
              maxlength="2083" autocomplete="url" spellcheck="false" aria-describedby="home-error">
            <button type="submit" class="button button-primary">Shorten URL</button>
          </div>
          <p class="message error" id="home-error" role="alert" hidden></p>
        </form>
        <div class="home-result" hidden>
          <div><strong>Short link</strong><a id="home-link"></a></div>
          <div class="home-result-actions">
            ${copyButton()}
            ${signedIn ? `<a class="button button-secondary" id="home-analytics" href="/dashboard" data-route>${icon("chart")} Analytics</a>` : ""}
          </div>
        </div>
        <p class="message" id="home-status" role="status"></p>
      </div>
    </section>
    <section class="shell feature-strip" aria-label="What you can do">
      <div><span class="feature-icon">${icon("link")}</span><div><h2>Shorten</h2><p>Create a shareable URL in seconds.</p></div></div>
      <div><span class="feature-icon">${icon("chart")}</span><div><h2>Track clicks</h2><p>${signedIn ? "See your link’s total clicks and recent referrers." : "Sign in to see click analytics for links you create."}</p></div></div>
      <div><span class="feature-icon">${icon("pause")}</span><div><h2>Manage links</h2><p>Deactivate a short link when you’re done with it.</p></div></div>
    </section>`;
}

export function authPage(registering, expired) {
  const title = registering ? "Create your account" : "Sign in";
  return `
    <section class="shell auth-wrap">
      <div class="panel auth-card">
        <span class="feature-icon">${icon("link")}</span>
        <h1>${title}</h1>
        ${expired ? '<p class="notice">Your session expired. Sign in to pick up where you left off.</p>' : ""}
        <form id="auth-form">
          <div class="field">
            <label for="email">Email</label>
            <input id="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <div class="field">
            <label for="password">Password</label>
            <input id="password" name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" minlength="8" ${registering ? 'aria-describedby="password-hint"' : ""} required>
            ${registering
              ? '<p class="hint" id="password-hint">Use at least 8 characters.</p>'
              : '<a class="forgot-link" href="/forgot-password" data-route>Forgot password?</a>'}
          </div>
          <p class="message error" id="auth-error" role="alert" hidden></p>
          <button class="button button-primary" type="submit">${registering ? "Create account" : "Sign in"} ${icon("arrow")}</button>
        </form>
        <div class="auth-divider"><span>or</span></div>
        <button class="button button-secondary google-button" id="google-sign-in" type="button">
          <img src="https://developers.google.com/static/identity/images/g-logo.png" width="18" height="18" alt="">
          Continue with Google
        </button>
        <p class="message error" id="google-error" role="alert" hidden></p>
        <p class="auth-alternate">${registering
          ? 'Already have an account? <a href="/login" data-route>Sign in</a>'
          : 'New to Linkline? <a href="/register" data-route>Create an account</a>'}</p>
      </div>
    </section>`;
}
