import re
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    context = browser.new_context(permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    frontend = "http://127.0.0.1:8000/"
    destination = frontend + "?destination=smoke"
    page.goto(frontend)
    page.get_by_role("textbox", name="Destination URL").fill(destination)
    page.get_by_role("button", name="Shorten URL").click()
    expect(page.get_by_role("status")).to_have_text("Short link ready.")
    short_link = page.locator("#home-link")
    short_url = short_link.get_attribute("href")
    assert short_url.startswith(frontend)
    page.get_by_role("button", name="Copy", exact=True).click()
    expect(page.get_by_role("status")).to_have_text("Short link copied.")
    assert page.evaluate("navigator.clipboard.readText()") == short_url
    short_link.click()
    expect(page).to_have_url(destination)
    expect(page.get_by_role("textbox", name="Destination URL")).to_be_visible()

    # Signed in, the homepage form creates an account link with analytics.
    page.goto(frontend + "register")
    page.get_by_role("textbox", name="Email").fill(f"smoke-{uuid4().hex}@example.com")
    page.get_by_label("Password").fill("linkline-smoke-password")
    page.get_by_role("button", name="Create account").click()
    expect(page.get_by_role("heading", name="My Links")).to_be_visible()
    page.get_by_role("link", name="Linkline home").click()
    page.get_by_role("textbox", name="Destination URL").fill(destination)
    page.get_by_role("button", name="Shorten URL").click()
    expect(page.get_by_role("status")).to_have_text("Short link ready.")
    expect(page.get_by_role("button", name="Shorten URL")).to_be_enabled()
    analytics = page.get_by_role("link", name="Analytics")
    expect(analytics).to_have_attribute("href", re.compile(r"^/links/\d+$"))
    analytics.click()
    expect(page.get_by_role("heading", name="Clicks per day")).to_be_visible()
    expect(page.get_by_role("heading", name="Sources")).to_be_visible()
    browser.close()
