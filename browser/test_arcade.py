"""Check Dracula button sounds with the browser's real Web Audio nodes."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.evaluate("""() => {
        window.effects = [];
        window.devices = new Set();
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
            const data = this.buffer.getChannelData(0);
            devices.add(this.context);
            effects.push({
                ms: Math.round(this.buffer.duration * 1000), loop: this.loop,
                peak: data.reduce((p, x) => Math.max(p, Math.abs(x)), 0),
                edges: [data[0], data[data.length - 1]],
            });
            return start.apply(this, args);
        };
    }""")
    page.hover('#rail [data-act="search"]')
    page.click("#quick")
    page.keyboard.press("Escape")
    assert page.evaluate("effects.length") == 0

    def rail(action):
        page.click(f'#rail [data-act="{action}"]')

    for action in ("files", "search", "snips", "issues", "terminal", "help"):
        rail(action)
    page.keyboard.press("Escape")
    rail("settings")
    sounds = page.locator('[data-pref="buttonSounds"]')
    expect(sounds).to_be_checked()
    page.keyboard.press("Escape")
    page.click("#run-now")
    expect(page.locator("#run-state")).to_have_text("Finished", timeout=30000)
    page.click("#debug-now")
    expect(page.locator("#run-state")).to_contain_text("Paused", timeout=30000)
    effects = page.evaluate("effects")
    assert len(effects) == 9 and effects[-1] != effects[-2], effects
    for clip in effects:
        assert 0.01 < clip["peak"] < 0.1 and 0 < clip["ms"] < 250
        assert not clip["loop"] and clip["edges"] == [0, 0]
    page.keyboard.press("Shift+F5")
    page.wait_for_function("devices.size === 1 && [...devices][0].state === 'suspended'")

    page.set_viewport_size({"width": 390, "height": 780})
    rail("settings")
    expect(sounds).to_be_in_viewport()
    sounds.uncheck()
    page.keyboard.press("Escape")
    rail("files")
    rail("settings")
    assert page.evaluate("effects.length") == 10
    sounds.check()
    page.select_option('select[data-pref="colour"]', "light")
    page.keyboard.press("Escape")
    rail("settings")
    page.keyboard.press("Escape")
    page.click("#run-now")
    assert page.evaluate("effects.length") == 10


if __name__ == "__main__":
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "Bloide.html"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        page = browser.new_page(viewport={"width": 1360, "height": 900}, offline=True)
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(source.resolve().as_uri())
        exercise(page)
        assert not errors, errors
        browser.close()
    print("Dracula rail, Run, Debug, idle, mobile settings and theme mute passed.")
