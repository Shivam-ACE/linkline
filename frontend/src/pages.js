import { icon } from "./ui.js";

export function homePage(signedIn) {
  return `
    <section class="shell hero">
      <div class="hero-copy">
        <h1>Make long links<br class="desktop-break"> <em>short.</em></h1>
        <p>Turn any web address into a link you can share, then see when people click it.</p>
        <div class="hero-actions">
          <a class="button button-primary" href="${signedIn ? "/dashboard" : "/register"}" data-route>
            ${signedIn ? "Go to My Links" : "Get started"} ${icon("arrow")}
          </a>
          ${signedIn ? "" : '<a class="button button-secondary" href="/login" data-route>Sign in</a>'}
        </div>
      </div>
      <div class="hero-visual" role="img" aria-label="Dashboard preview with a short link, its destination, and a 24-click activity card">
        <div class="preview-window" aria-hidden="true">
          <div class="preview-top"><i></i><i></i><i></i><span>My Links</span></div>
          <div class="preview-content">
            <div class="preview-label">Destination URL</div>
            <div class="preview-input">https://example.com/guides/getting-started</div>
            <div class="preview-result">
              <span class="preview-icon">${icon("link")}</span>
              <div><span>Short link</span><strong>linkline.example/g8</strong></div>
              <span class="preview-copy">${icon("copy")}</span>
            </div>
          </div>
        </div>
        <div class="preview-activity" aria-hidden="true">
          <div><span>Total clicks</span><strong>24</strong></div>
          <div class="preview-bars"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        </div>
      </div>
    </section>
    <section class="shell feature-strip" aria-label="What you can do">
      <div><span class="feature-icon">${icon("link")}</span><div><h2>Shorten</h2><p>Create a shareable URL in seconds.</p></div></div>
      <div><span class="feature-icon">${icon("chart")}</span><div><h2>Track clicks</h2><p>See your link’s total clicks and recent referrers.</p></div></div>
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
