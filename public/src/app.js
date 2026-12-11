import { request } from "./api.js";
import { renderAnalytics } from "./analytics.js";
import { beginGoogle, renderAuth, renderForgotPassword, renderGoogleCallback, renderPasswordReset } from "./auth.js";
import { renderDashboard } from "./dashboard.js";
import { bindHomeShortener } from "./home.js";
import { homePage } from "./pages.js";
import { errorPanel, escapeHtml, icon } from "./ui.js";

const header = document.querySelector("#header");
const main = document.querySelector("#main");
const tokenKey = "linkline.access-token";
let token = sessionStorage.getItem(tokenKey);
let user = null;
let routeController;
let returnTo = "/dashboard";
let expired = false;
let draft = "";

function path() {
  return window.location.pathname.replace(/\/+$/, "") || "/";
}

function navigate(destination, replace = false) {
  if (destination !== path()) {
    history[replace ? "replaceState" : "pushState"](null, "", destination);
  }
  render(true);
}

function resetSession() {
  user = null;
  token = null;
  sessionStorage.removeItem(tokenKey);
}

function expire(currentDraft) {
  if (currentDraft !== undefined) draft = currentDraft;
  returnTo = path();
  resetSession();
  expired = true;
  navigate("/login", true);
}

function renderHeader() {
  header.innerHTML = `
    <div class="shell header-inner">
      <a class="brand" href="/" data-route aria-label="Linkline home"><span class="brand-mark">${icon("link")}</span> Linkline</a>
      <nav aria-label="Main navigation">
        ${user ? `
          <a class="nav-link" href="/dashboard" data-route ${path() === "/dashboard" ? 'aria-current="page"' : ""}>My Links</a>
          <span class="user-email" title="${escapeHtml(user.email)}">${escapeHtml(user.email)}</span>
          <button class="button button-secondary" type="button" id="sign-out">Sign out</button>` : `
          <a class="nav-link" href="/login" data-route ${path() === "/login" ? 'aria-current="page"' : ""}>Sign in</a>
          <a class="button button-primary nav-register" href="/register" data-route ${path() === "/register" ? 'aria-current="page"' : ""}>Get started</a>`}
      </nav>
    </div>`;
  header.querySelector("#sign-out")?.addEventListener("click", () => {
    resetSession();
    draft = "";
    returnTo = "/dashboard";
    navigate("/login");
  });
}

async function setSession(login, signal, flow) {
  const account = await request("/auth/me", { token: login.access_token, signal });
  if (signal.aborted) return;
  token = login.access_token;
  user = account;
  sessionStorage.setItem(tokenKey, token);
  expired = false;
  const next = flow?.returnTo ?? returnTo;
  draft = flow?.draft ?? draft;
  returnTo = "/dashboard";
  navigate(/^\/(dashboard|links\/\d+)$/.test(next) ? next : "/dashboard", true);
  const status = main.querySelector("#dashboard-status");
  if (status && flow?.notice) status.textContent = flow.notice;
}

function addPasswordAction(signal) {
  if (!user.google_connected) return;
  const heading = main.querySelector(".page-heading");
  heading.classList.add("dashboard-heading");
  const action = document.createElement("div");
  action.className = "account-password";
  action.innerHTML = '<button class="button button-secondary" type="button">Set or change password</button><p class="message error" role="alert" hidden></p>';
  heading.append(action);
  const button = action.querySelector("button");
  button.addEventListener("click", () => beginGoogle(button, action.querySelector("p"), {
    setPassword: true, token, signal, returnTo: "/dashboard", draft: main.querySelector("#destination-url").value,
  }));
}

function render(focus = false) {
  routeController?.abort();
  routeController = new AbortController();
  const { signal } = routeController;
  const currentPath = path();
  if (currentPath === "/verify-email") {
    navigate("/login", true);
    return;
  }
  const analytics = /^\/links\/(\d+)$/.exec(currentPath);
  const auth = currentPath === "/login" || currentPath === "/register";
  if (!user && (currentPath === "/dashboard" || analytics)) {
    returnTo = currentPath;
    navigate("/login", true);
    return;
  }
  if (user && auth) {
    navigate("/dashboard", true);
    return;
  }

  renderHeader();
  document.title = "Linkline — URL Shortener";
  if (currentPath === "/") {
    main.innerHTML = homePage(Boolean(user));
    bindHomeShortener(main, { token: user ? token : null, signal, expire });
  } else if (auth) {
    const registering = currentPath === "/register";
    document.title = (registering ? "Create an account" : "Sign in") + " | Linkline";
    renderAuth(main, {
      registering, expired, signal, onSession: setSession,
      onGoogle: (button, message) => beginGoogle(button, message, { signal, returnTo, draft }),
    });
  } else if (currentPath === "/forgot-password") {
    document.title = "Forgot password | Linkline";
    renderForgotPassword(main, signal);
  } else if (currentPath === "/reset-password") {
    document.title = "Reset password | Linkline";
    renderPasswordReset(main, { signal, onSession: setSession });
  } else if (currentPath === "/auth/google/callback") {
    document.title = "Google sign-in | Linkline";
    renderGoogleCallback(main, { token, signal, onSession: setSession });
  } else if (currentPath === "/dashboard") {
    document.title = "My Links | Linkline";
    renderDashboard(main, { token, signal, expire, draft });
    draft = "";
    addPasswordAction(signal);
  } else if (analytics) {
    document.title = "Link analytics | Linkline";
    renderAnalytics(main, analytics[1], { token, signal, expire });
  } else {
    main.innerHTML = '<section class="shell auth-wrap"><div class="panel empty-state"><h1>Page not found</h1><a class="button button-secondary" href="/" data-route>Go home</a></div></section>';
  }
  if (focus) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-route]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  navigate(link.pathname);
});
window.addEventListener("popstate", () => render(true));

async function start() {
  if (token) {
    try {
      user = await request("/auth/me", { token });
    } catch (error) {
      if (error.status === 401) {
        resetSession();
        expired = true;
      } else {
        main.innerHTML = `<section class="shell auth-wrap">${errorPanel(error.message, '<button class="button button-secondary" type="button">Try again</button>')}</section>`;
        main.querySelector("button").addEventListener("click", () => {
          main.innerHTML = '<p class="initial-status" role="status">Loading Linkline…</p>';
          start();
        });
        return;
      }
    }
  }
  render();
}

start();
