import os

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    context = browser.new_context(permissions=["clipboard-read", "clipboard-write"])
    context.route("https://example.com/docs", lambda route: route.fulfill(body="Linkline test destination"))
    page = context.new_page()
    page.goto("http://127.0.0.1:5173/")
    page.get_by_role("textbox", name="Destination URL").fill("https://example.com/docs")
    page.get_by_role("button", name="Shorten URL").click()
    expect(page.get_by_role("status")).to_have_text("Short link ready.")
    short_link = page.locator("#guest-link")
    short_url = short_link.get_attribute("href")
    assert short_url.startswith(os.environ["LINKLINE_API_URL"] + "/")
    page.get_by_role("button", name="Copy", exact=True).click()
    expect(page.get_by_role("status")).to_have_text("Short link copied.")
    assert page.evaluate("navigator.clipboard.readText()") == short_url
    short_link.click()
    expect(page.locator("body")).to_have_text("Linkline test destination")
    browser.close()
