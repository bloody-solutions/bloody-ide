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

    def check_portrait(cue=None):
        # Sample between transitions. The three M frames in "code" span the
        # pause between "runs" and "but". A dash leaves the portrait uncovered.
        blink, lips = {
            "laugh": (1240, "E-E-EEE-"),
            "bats": (1550, "OEAE-MAA"),
            "visitor": (1300, "EOEO--MM"),
            "code": (1510, "-OAEMMMA"),
            None: (1300, "--------"),
        }[cue]
        result = scene.locator(".vampire").evaluate("""(face, blink) => {
            const clocks = face.getAnimations({subtree: true}).map(a => [a, a.currentTime]);
            function seek(ms) {
                for (const [a] of clocks) a.currentTime = ms;
            }
            const mouth = getComputedStyle(face.querySelector('.countess-mouth'));
            const eyes = getComputedStyle(face.querySelector('.countess-blink'));
            const lips = [400, 600, 940, 1200, 1350, 1600, 1800, 1870].map(ms => {
                seek(ms);
                if (mouth.opacity === '0') return '-';
                return 'MOEA'[Math.round(parseFloat(mouth.backgroundPositionX) * .03)];
            }).join('');
            const lids = [blink - 100, blink + 20, blink + 140].map(ms => {
                seek(ms);
                return eyes.opacity;
            }).join('');
            const visible = [...face.querySelectorAll('img')].filter(img =>
                img.checkVisibility({opacityProperty: true, visibilityProperty: true}));
            const image = visible[0];
            const box = face.getBoundingClientRect();
            const left = (image.getBoundingClientRect().left - box.left) / box.width;
            const single = visible.length === 1 && getComputedStyle(image).opacity === '1';
            for (const [a, time] of clocks) a.currentTime = time;
            return {single, pose: image.className, left, lips, lids};
        }""", blink)
        assert result["single"], result
        assert result["lips"] == lips and result["lids"] == ("010" if cue else "000"), result
        if cue == "laugh":
            assert result["pose"] == "countess-laugh" and .06 < result["left"] < .08, result
        elif cue:
            assert result["pose"] == "countess-smile" and abs(result["left"]) < .01, result

    hit(bats.first)
    expect(scene.locator(".bat.struck")).to_have_count(1, timeout=1000)
    expect(scene.locator(".gore").first).to_be_visible(timeout=1000)
    assert page.evaluate("!apparition() && cues.length === 0 && chirps === 1")
    hit(castle)
    page.wait_for_function("apparition()", timeout=2000)
    assert scene.evaluate("""scene => {
        const depth = node => Number(getComputedStyle(node).zIndex);
        const face = depth(scene.querySelector('.vampire'));
        return [...scene.querySelectorAll('.bat, .gore')].every(node => depth(node) < face)
            && face < depth(scene.querySelector('.taunt'));
    }""")
    assert scene.locator(".vampire img").evaluate_all("""async images => {
        await Promise.all(images.map(img => img.decode()));
        return images.length === 2 && images[0].src !== images[1].src &&
            images.every(img => img.src.startsWith('data:image/') &&
                img.naturalWidth > 0 && img.naturalHeight > 0);
    }""")
    check_portrait("laugh")
    page.wait_for_function("cues.length === 1 && cues[0].started", timeout=3000)
    assert page.evaluate("""cues[0].src.startsWith('data:audio/mpeg')""")
    expect(scene.locator(".gore")).to_have_count(0, timeout=3500)
    expect(scene.locator(".bat.struck")).to_have_count(0, timeout=5000)
    expect(scene.locator(".vampire")).to_have_count(0, timeout=6000)

    # The first visit is always the laugh. A hit changes the next response
    # once, then the ordinary sequence continues after each complete line.
    for count, (cue, line) in enumerate([
        ("bats", "Those bats were mine!"), ("visitor", "Back so soon, little mortal?"),
        ("code", "Your code runs... but can you?"),
    ], start=2):
        expect(scene.locator(".vampire")).to_have_count(0, timeout=6000)
        castle.press("Enter")
        expect(scene.locator(".taunt")).to_have_text(line)
        check_portrait(cue)
        page.wait_for_function(f"cues.length === {count} && cues.at(-1).started", timeout=3000)
    assert page.evaluate("""new Set(cues.map(c => c.src)).size === 4 &&
        new Set(cues.map(c => c.node)).size === 1""")
    expect(scene.locator(".vampire")).to_have_count(1)

    # Interrupt the real offline voice, then return while the splash is live.
    hit(castle)
    expect(scene.locator(".rupture")).to_have_count(1, timeout=900)
    expect(scene.locator(".vampire")).to_have_count(0)
    expect(scene.locator(".taunt")).to_be_empty()
    page.wait_for_function("cues.length === 5 && cues[4].started")
    assert page.evaluate("cues[3].node.paused && cues[4].node !== cues[3].node")
    castle.press("Enter")
    expect(scene).to_have_attribute("data-rage", "1")
    expect(scene.locator(".taunt")).to_have_text("I was speaking, you little shit.")
    expect(scene.locator(".vampire .blight")).to_have_count(1)
    expect(scene.locator(".rupture")).to_have_count(0)
    page.wait_for_function("cues.length === 6 && cues[5].started")
    assert page.evaluate("cues[4].node.paused && cues[5].src !== cues[3].src")

    # With motion and sound disabled the artwork still accepts both hits.
    page.click('#rail [data-act="settings"]')
    page.uncheck('[data-pref="buttonSounds"]')
    assert page.evaluate("cues.at(-1).node.paused")
    page.keyboard.press("Escape")
    # The media query change clears the previous scene, including bat hits.
    # Wait for that event before clicking a stationary bat at mobile size.
    page.evaluate("""() => {
        window.chirps = 0;
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        window.motionChanged = false;
        motion.addEventListener('change', e => window.motionChanged = e.matches, {once: true});
    }""")
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_function("window.motionChanged", timeout=3000)
    page.set_viewport_size({"width": 390, "height": 780})
    expect(scene).to_be_visible()
    bats.last.click()
    expect(scene.locator(".bat.struck")).to_have_count(1, timeout=1000)
    castle.click()
    page.wait_for_function("apparition()", timeout=1500)
    check_portrait()
    # The static, silent version still reacts, including on narrow screens.
    for level in range(1, 6):
        castle.click()
        expect(scene.locator(".vampire")).to_have_count(0)
        castle.click()
        expect(scene).to_have_attribute("data-rage", str(level))
        expect(scene.locator(".taunt")).not_to_be_empty()
    assert page.evaluate("cues.length === 6 && chirps === 0")
    assert scene.evaluate("e => !e.getAnimations({subtree: true}).length")
    expect(page.locator("#tabs .tab")).to_have_count(0)
    page.locator('#empty > button[data-act="quick"]').click()
    page.keyboard.press("Enter")
    expect(scene).to_be_hidden()
    expect(scene.locator(".vampire, .gore, .struck, .rupture")).to_have_count(0)
