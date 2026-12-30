"""Check the real packaged clips and moving pennants under the Pages subpath."""

from playwright.sync_api import expect

from test_easter import RETALIATION, check_inferno, check_reply


def check_hair(source):
    # Seek a detached copy so playback speed and dropped frames don't affect
    # the test. A blob also works with local servers without range support.
    peaks = source.evaluate("""async source => {
        const url = URL.createObjectURL(await (await fetch(source.currentSrc)).blob());
        const video = document.createElement('video');
        video.preload = 'auto';
        video.muted = true;
        const wait = event => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Timed out waiting for ' + event)), 5000);
            video['on' + event] = () => { clearTimeout(timer); resolve(); };
            video.onerror = () => { clearTimeout(timer); reject(Error('Cannot decode laugh')); };
        });
        const canvas = document.createElement('canvas');
        const w = 87, h = 71, moonRed = 180;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const frames = [];
        try {
            const loaded = wait('loadedmetadata');
            video.src = url;
            await loaded;
            // The hair against the red moon used to flash at 30 fps here.
            // The first 18 frames of silence were trimmed from this clip.
            for (const n of [39, 40, 41]) {
                const ready = wait('seeked');
                video.currentTime = (n + 0.5) / 30;
                await ready;
                const crop = y => {
                    ctx.drawImage(video, 36, y, w, h, 0, 0, w, h);
                    return ctx.getImageData(0, 0, w, h).data;
                };
                const rgb = crop(87), matte = crop(87 + 326);
                const pixels = [];
                for (let i = 0; i < rgb.length; i += 4) {
                    const a = matte[i + 1];
                    pixels.push(a, moonRed + (rgb[i] - moonRed) * a / 255);
                }
                frames.push(pixels);
            }
        } finally {
            URL.revokeObjectURL(url);
        }
        // Measure only reversals, so steady motion across an edge is fine.
        const [prev, cur, next] = frames;
        if ([prev, next].some(frame => frame.every((v, i) => v === cur[i]))) {
            throw Error('Expected three distinct frames of the moving hair');
        }
        const peak = [0, 0];
        for (let i = 0; i < cur.length; ++i) {
            const lo = Math.min(prev[i], next[i]), hi = Math.max(prev[i], next[i]);
            peak[i % 2] = Math.max(peak[i % 2], cur[i] - hi, lo - cur[i]);
        }
        return peak;
    }""")
    assert max(peaks) < 50, f"Hair flashed against the moon (alpha, composited red): {peaks}"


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
    source = scene.locator("video.film-source")
    film = scene.locator("canvas.encounter")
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

    def finish():
        # Seek to the end and let the actual ended event dismiss the film.
        if source.count():
            source.evaluate("v => {if (isFinite(v.duration)) v.currentTime = v.duration}")
        expect(source).to_have_count(0, timeout=7500)

    def play(name, text):
        finish()
        castle.press("Enter")
        expect(scene).to_have_attribute("data-cue", name)
        expect(film).to_have_count(1)
        expect(film).to_be_visible(timeout=7000)
        assert film.evaluate("""face => {
            const depth = node => Number(getComputedStyle(node).zIndex);
            return [...face.parentElement.querySelectorAll('.bat')].every(bat => depth(bat) < depth(face))
                && depth(face) < depth(face.parentElement.querySelector('.taunt'));
        }""")
        expect(scene.locator(".taunt")).to_have_text(text)
        assert source.evaluate("""v => v.videoWidth === 392 && v.videoHeight === 652 &&
            getComputedStyle(v).opacity === '0' && v.playsInline && !v.paused &&
            (v.parentElement.dataset.cue === 'laugh' ? v.src.startsWith('data:video/mp4') :
             v.src.endsWith('/' + v.parentElement.dataset.cue + '.rgba.mp4'))""")

    def check_alpha():
        # Check the displayed pixels. The former masked rectangle also had
        # transparent corners, but covered the animated sky and flags.
        page.wait_for_function("""() => {
            const c = document.querySelector('.citadel canvas.encounter');
            return c && c.getContext('2d').getImageData(198, 180, 1, 1).data[3] === 255;
        }""", timeout=5000)
        assert film.evaluate("""canvas => {
            const {width: w, height: h} = canvas;
            const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
            const alpha = (x, y) => data[(y * w + x) * 4 + 3];
            const sky = [[90, 37], [305, 32], [18, 147], [366, 170], [196, 325]];
            let soft = 0;
            for (let y = 16; y < 130; ++y) {
                for (let x = 56; x < 334; ++x) {
                    const a = alpha(x, y);
                    if (a > 20 && a < 235) soft++;
                }
            }
            return w === 392 && h === 326 && soft > 100 &&
                sky.every(([x, y]) => alpha(x, y) === 0) && alpha(181, 207) === 255;
        }""")
        assert castle.evaluate("b => getComputedStyle(b).outlineStyle === 'none'")
        assert scene.locator(".taunt").evaluate("t => getComputedStyle(t).backgroundImage === 'none'")

    # The first laugh should animate even before any media request.
    play("laugh", "")
    assert source.evaluate("v => 4.15 < v.duration && v.duration < 4.25")
    page.wait_for_function("() => document.querySelector('.film-source').currentTime > .6")
    check_alpha()
    check_hair(source)
    assert not requests
    scene.locator(".bat").first.press("Enter")
    finish()

    # Block the first streamed reply and compare two samples from the face
    # itself. A CSS fade over an otherwise frozen portrait must not pass.
    pending = []
    page.route("**/bats.rgba.mp4", lambda route: pending.append(route), times=1)
    with page.expect_request("**/bats.rgba.mp4"):
        castle.click()
    opening = scene.locator("canvas.entrance")
    expect(opening).to_be_visible(timeout=1000)
    preview = opening.element_handle()
    assert preview.evaluate("""async c => {
        const ctx = c.getContext('2d');
        const crop = () => ctx.getImageData(128, 120, 130, 120).data;
        const first = crop();
        const until = performance.now() + 500;
        do {
            await new Promise(requestAnimationFrame);
            const second = crop();
            let changed = 0;
            for (let i = 0; i < first.length; i += 4) {
                if (first[i + 3] && second[i + 3] && Math.abs(first[i] - second[i]) > 4) ++changed;
            }
            if (changed > 100) return c.isConnected && ctx.getImageData(12, 12, 1, 1).data[3] === 0;
        } while (performance.now() < until);
        return false;
    }""")
    assert pending
    pending.pop().fallback()
    expect(film).to_be_visible(timeout=7000)
    expect(scene).to_have_attribute("data-cue", "bats")
    expect(scene.locator(".taunt")).to_have_text("Those bats were mine!")
    assert preview.evaluate("c => c === document.querySelector('.citadel .encounter')")
    check_alpha()
    assert requests and all(url.endswith("/bats.rgba.mp4") for url in requests)
    play("visitor", "Back so soon, little mortal?")
    scene.locator(".bat").last.press("Enter")
    play("little-shit", "You little shit. I liked that one.")
    play("code", "Your code runs... but can you?")
    for _ in range(5):
        finish()
        castle.press("Enter")
        expect(film).to_be_visible(timeout=7000)
    play("beating", "Listen. It's still beating.")
    check_alpha()
    # An interruption stops the old video and leaves no transparent rectangle.
    # Every visit must have a unique curse and matching spoken performance.
    curses = set()
    for level, (name, text) in enumerate(RETALIATION[:-1], 1):
        old = source.element_handle()
        castle.click()
        expect(scene.locator("canvas.rupture")).to_be_visible(timeout=1000)
        curse = scene.locator(".taunt.curse")
        expect(curse).to_be_visible(timeout=1000)
        curses.add(curse.inner_text())
        assert old.evaluate("v => v.paused && !v.isConnected && !v.hasAttribute('src')")
        expect(film).to_have_count(0)
        play(name, text)
        check_reply(scene, level, name, text)
        if level == 10:  # Higher levels grow horns over some sky samples.
            check_alpha()
    assert len(curses) == 19 and "" not in curses
    castle.click()
    film20 = page.locator("#inferno video.film-source")
    expect(film20).to_have_count(1)
    expect(page.locator("#inferno .encounter")).to_be_visible(timeout=5000)
    assert film20.evaluate("v => v.src.endsWith('/wrath-silence.rgba.mp4')")
    film20.evaluate("v => {v.currentTime = v.duration}")
    expect(film20).to_have_count(0)
    check_inferno(page)
    expect(scene.locator(".castle-hit")).to_have_attribute("aria-label", "Haunted castle")
    page.emulate_media(reduced_motion="reduce")
    expect(film).to_have_count(0)
    expect(source).to_have_count(0)
    expect(flags).to_have_count(0)
    page.emulate_media(reduced_motion="no-preference")
    expect(flags).to_be_visible()

    # Interrupt while still loading. A late response cannot resurrect her.
    play("laugh", "")
    castle.press("Enter")
    page.route("**/wrath-manners.rgba.mp4", lambda route: pending.append(route), times=1)
    with page.expect_request("**/wrath-manners.rgba.mp4"):
        castle.press("Enter")
    expect(opening).to_be_visible()
    assert pending
    castle.press("Enter")
    expect(opening).to_have_count(0)
    expect(source).to_have_count(0)
    expect(scene.locator(".rupture")).to_have_count(1)
    pending.pop().abort()
    page.emulate_media(reduced_motion="reduce")
    expect(flags).to_have_count(0)
    page.emulate_media(reduced_motion="no-preference")
    expect(flags).to_be_visible()

    # Simulate a missing file on an otherwise online visit.
    play("laugh", "")
    castle.press("Enter")
    page.route("**/wrath-manners.rgba.mp4", lambda route: route.abort())
    castle.press("Enter")
    expect(scene.locator(".vampire")).to_be_visible()
    expect(film).to_have_count(0)
    expect(source).to_have_count(0)
    expect(scene.locator(".vampire .blight")).to_have_count(1)
    check_reply(scene, 1, *RETALIATION[0])
    castle.press("Enter")
    page.locator('#empty > button[data-act="quick"]').click()
    page.keyboard.press("Enter")
    expect(scene).to_be_hidden()
    expect(flags).to_have_count(0)
    expect(scene.locator(".rupture, .film-source, .vampire, .entrance, .encounter")).to_have_count(0)
