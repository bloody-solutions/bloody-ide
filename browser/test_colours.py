"""Check rendered Blood colours offline with Python Playwright and Chromium."""
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
html = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "Bloide.html"


def colours(editor):
    # Include bare text nodes so a missing highlight cannot silently pass.
    return editor.evaluate(r"""editor => {
        const words = {plain: getComputedStyle(editor).color};
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode());)
            for (const [word] of node.data.matchAll(/\b(km|speed|seconds|remainder|note)\b/g))
                (words[word] ??= []).push(getComputedStyle(node.parentElement).color);
        return words;
    }""")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    page = browser.new_page(viewport={"width": 1360, "height": 860}, offline=True)
    page.goto(html.as_uri())
    page.locator("#tabs").get_by_text("math.blood", exact=True).click()
    editor = page.locator("#editor .cm-content")
    expect(editor).to_contain_text("fn nearest_second")
    demo = colours(editor)
    param, local = demo["km"][0], demo["seconds"][0]
    assert len({demo["plain"], param, local}) == 3, demo
    assert demo["km"] == [param] * 3 and demo["speed"] == [param] * 5, demo
    assert demo["seconds"] == [local] * 3 and demo["remainder"] == [local] * 3, demo

    editor.focus()
    key = page.keyboard
    key.press("Control+a")
    key.insert_text("""namespace bloide

fn first(km: u64) -> u64 {
    let seconds = km
    seconds
}

fn second(seconds: u64) -> u64 {
    let km = seconds
    // note km seconds
    let label = "note km seconds"
    km
}""")
    expect(editor).to_contain_text("fn second")
    sample = colours(editor)
    comment, string = sample["note"]
    assert {comment, string}.isdisjoint({param, local}), sample
    assert sample["km"] == [param, param, local, comment, string, local], sample
    assert sample["seconds"] == [local, local, param, param, comment, string], sample

    key.press("Control+End")
    key.press("ArrowUp")
    key.press("End")
    key.press("Control+Shift+ArrowLeft")
    key.insert_text("seconds")
    expect(editor.locator(".cm-line").nth(-2)).to_have_text("seconds")
    edited = colours(editor)
    assert edited["km"] == sample["km"][:-1], edited
    assert edited["seconds"] == sample["seconds"] + [param], edited
    browser.close()

print("Variable colours, function scopes, comments, strings and live edits passed.")
