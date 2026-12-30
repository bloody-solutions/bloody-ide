"""Exercise the castle and bat secrets with real pointer hits and offline audio."""

from playwright.sync_api import expect


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.context.set_offline(True)
    page.emulate_media(reduced_motion="no-preference")
    for _ in range(page.locator("#tabs .tab").count()):
        page.locator("#tabs .tab.active .close").click()
    scene = page.locator("#empty .citadel")
    bats = scene.locator(".bat")
    castle = scene.locator(".castle-hit")
    expect(scene).to_be_visible()
    expect(bats).to_have_count(3)

    # Keep real decoding and playback. Compare the clips in the browser so
    # their full data URLs never appear in the test log.
    page.evaluate("""() => {
        window.cues = [];
        window.chirps = 0;
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
            chirps++;
            return start.apply(this, args);
        };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (...args) {
            const cue = {src: this.src, started: false, node: this};
            cues.push(cue);
            const result = play.apply(this, args);
            result.then(() => cue.started = true, () => cue.started = false);
            return result;
        };
        window.apparition = () => {
            const face = document.querySelector('.citadel .vampire');
            return !!face?.getClientRects().length && getComputedStyle(face).opacity > 0.1;
        };
    }""")

    def hit(target):
        # Locator.click waits for a stable rectangle, which a flying bat
        # never has. A mouse click also catches overlays stealing events.
        box = target.bounding_box()
        assert box
        page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)

    hit(bats.first)
    expect(scene.locator(".bat.struck")).to_have_count(1, timeout=1000)
    expect(scene.locator(".gore").first).to_be_visible(timeout=1000)
    assert page.evaluate("!apparition() && cues.length === 0 && chirps === 1")
    hit(castle)
    page.wait_for_function("apparition()", timeout=2000)
    page.wait_for_function("cues.length === 1 && cues[0].started", timeout=3000)
    assert page.evaluate("""cues[0].src.startsWith('data:audio/mpeg')""")
    expect(scene.locator(".gore")).to_have_count(0, timeout=3500)
    expect(scene.locator(".bat.struck")).to_have_count(0, timeout=5000)
    page.wait_for_function("!apparition()", timeout=6000)

    # The first visit is always the laugh. A hit changes the next response
    # once, then the ordinary sequence continues, even on rapid clicks.
    for count, line in enumerate([
        "Those bats were mine!", "Back so soon, little mortal?", "Your code runs... but can you?",
    ], start=2):
        castle.press("Enter")
        expect(scene.locator(".taunt")).to_have_text(line)
        page.wait_for_function(f"cues.length === {count} && cues.at(-1).started", timeout=3000)
    assert page.evaluate("""new Set(cues.map(c => c.src)).size === 4 &&
        new Set(cues.map(c => c.node)).size === 1""")
    expect(scene.locator(".vampire")).to_have_count(1)

    # With motion and sound disabled the artwork still accepts both hits.
    page.click('#rail [data-act="settings"]')
    page.uncheck('[data-pref="buttonSounds"]')
    assert page.evaluate("cues.at(-1).node.paused")
    page.keyboard.press("Escape")
    page.evaluate("window.chirps = 0")
    page.emulate_media(reduced_motion="reduce")
    page.set_viewport_size({"width": 390, "height": 780})
    expect(scene).to_be_visible()
    hit(bats.last)
    expect(scene.locator(".bat.struck")).to_have_count(1, timeout=1000)
    hit(castle)
    page.wait_for_function("apparition()", timeout=1500)
    assert page.evaluate("cues.length === 4 && chirps === 0")
    assert scene.evaluate("e => !e.getAnimations({subtree: true}).length")
    expect(page.locator("#tabs .tab")).to_have_count(0)
    page.locator('#empty > button[data-act="quick"]').click()
    page.keyboard.press("Enter")
    expect(scene).to_be_hidden()
    expect(scene.locator(".vampire, .gore, .struck")).to_have_count(0)
