"""Check the real packaged clips and moving pennants under the Pages subpath."""

from playwright.sync_api import expect


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.emulate_media(reduced_motion="no-preference")
    requests = []
    page.on("request", lambda r: requests.append(r.url) if r.url.endswith(".mp4") else None)
    for _ in range(page.locator("#tabs .tab").count()):
        page.locator("#tabs .tab.active .close").click()
    scene = page.locator("#empty .citadel")
    castle = scene.locator(".castle-hit")
    flags = scene.locator("canvas.pennants")
    film = scene.locator("video.encounter")
    expect(flags).to_be_visible()
    # Keep both the normal and focus layouts animated.
    for _ in range(2):
        before = flags.evaluate("c => c.toDataURL()")
        page.wait_for_function(
            "before => document.querySelector('.pennants')?.toDataURL() !== before", arg=before
        )
        page.keyboard.press("Control+Shift+Enter")
        expect(flags).to_be_visible()
    assert not requests

    # Chromium builds without H.264 should use the embedded portrait.
    if not page.evaluate("""() => document.createElement('video').canPlayType(
            'video/mp4; codecs="avc1.64001f, mp4a.40.2"')"""):
        castle.press("Enter")
        expect(scene.locator(".vampire")).to_be_visible()
        return

    def play(name, text):
        castle.press("Enter")
        expect(scene).to_have_attribute("data-cue", name)
        expect(film).to_have_count(1)
        expect(film).to_be_visible(timeout=7000)
        expect(scene.locator(".taunt")).to_have_text(text)
        assert film.evaluate("""v => v.videoWidth === 392 && v.videoHeight === 326 &&
            v.playsInline && v.src.endsWith('/' + v.parentElement.dataset.cue + '.mp4') && !v.paused""")

    play("laugh", "")
    assert all(url.endswith("/laugh.mp4") for url in requests) and requests
    scene.locator(".bat").first.press("Enter")
    play("bats", "Those bats were mine!")
    play("visitor", "Back so soon, little mortal?")
    scene.locator(".bat").last.press("Enter")
    play("little-shit", "You little shit. I liked that one.")
    play("code", "Your code runs... but can you?")
    page.emulate_media(reduced_motion="reduce")
    expect(film).to_have_count(0)
    expect(flags).to_have_count(0)
    page.emulate_media(reduced_motion="no-preference")
    expect(flags).to_be_visible()

    # Simulate a missing file on an otherwise online visit.
    page.route("**/*.mp4", lambda route: route.abort())
    castle.press("Enter")
    expect(scene.locator(".vampire")).to_be_visible()
    expect(film).to_have_count(0)
    page.locator('#empty > button[data-act="quick"]').click()
    page.keyboard.press("Enter")
    expect(scene).to_be_hidden()
    expect(flags).to_have_count(0)
