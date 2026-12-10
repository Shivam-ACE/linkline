import os

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    context = browser.new_context(permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    frontend = "http://127.0.0.1:5173/"
    destination = frontend + "?destination=smoke"
    page.goto(frontend)
    page.get_by_role("textbox", name="Destination URL").fill(destination)
    page.get_by_role("button", name="Shorten URL").click()
    expect(page.get_by_role("status")).to_have_text("Short link ready.")
    short_link = page.locator("#guest-link")
    short_url = short_link.get_attribute("href")
    assert short_url.startswith(os.environ["LINKLINE_API_URL"] + "/")
    page.get_by_role("button", name="Copy", exact=True).click()
    expect(page.get_by_role("status")).to_have_text("Short link copied.")
    assert page.evaluate("navigator.clipboard.readText()") == short_url
    short_link.click()
    expect(page).to_have_url(destination)
    expect(page.get_by_role("textbox", name="Destination URL")).to_be_visible()
    browser.close()
