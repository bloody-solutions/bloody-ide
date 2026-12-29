"""Verify desktop menu tracking and dismissal in a local or hosted Bloide build."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    popup = page.locator("#pop")
    active = page.locator('#menubar button[aria-expanded="true"]')

    def menu(name):
        return page.locator(f'#menubar button[data-act="{name}"]')

    def closed():
        menu("Edit").hover()
        expect(popup).to_be_hidden()
        expect(active).to_have_count(0)

    closed()
    menu("File").click()
    for name, action in [("File", "project"), ("Edit", "undo"), ("View", "sidebar"),
                         ("Help", "help"), ("View", "settings")]:
        menu(name).hover()
        expect(active).to_have_text(name)
        item = popup.locator(f'button[data-act="{action}"]')
        expect(item).to_be_visible()
    item.hover()
    expect(active).to_have_text("View")
    item.click()
    expect(page.locator("#modal")).to_be_visible()
    page.keyboard.press("Escape")
    closed()

    menu("File").click()
    menu("Help").hover()
    page.keyboard.press("Escape")
    closed()
    menu("File").click()
    page.mouse.click(2, 2)
    closed()
    menu("Help").click()
    menu("Help").click()
    closed()

    page.locator('header [data-act="runMenu"]').click()
    menu("File").hover()
    expect(popup.locator('button[data-act="debug"]')).to_be_visible()
    expect(active).to_have_count(0)


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 860}, offline=url.startswith("file:"))
            page.goto(url)
            exercise(page)
        finally:
            browser.close()
    print("Menu tracking, commands, dismissal and unrelated popups passed.")
