"""Exercise the castle and bat secrets with real pointer hits and offline audio."""

from playwright.sync_api import expect


RETALIATION = [
    ("wrath-manners", "I was speaking, you little shit."),
    ("wrath-knock", "Ever heard of knocking, arsehole?"),
    ("wrath-carpet", "Oh, for fuck's sake. The carpet."),
    ("wrath-dress", "That's my blood on the fucking ceiling."),
    ("clusterfuck", "What a glorious little clusterfuck."),
    ("bug", "One little bug. Shall I squash it?"),
    ("once", "Once more, and I'll know your name."),
    ("blood-bag", "Hold still, blood bag."),
    ("hungry", "Shit. You've gone and made me hungry."),
    ("dare", "Click again, blood bag. I fucking dare you."),
    ("wrath-finger", "One more click and I keep the finger."),
    ("mouth", "Hell of a mouth on you. May I keep it?"),
    ("wrath-teeth", "I'm counting your teeth, you smug little prick."),
    ("wrath-last-word", "I get the last fucking word!"),
    ("run", "Run, little blood bag. I like it warm."),
    ("wrath-hearse", "Keep clicking, shithead. I'll keep the hearse warm."),
    ("wrath-curse", "I curse your filthy little hands, you bastard."),
    ("wrath-grave", "May your own fucking shadow dig your grave."),
    ("wrath-inside-out", "You little fuck. I can hear your bones praying."),
    ("wrath-silence", "Shut the fuck up and bleed, blood bag!"),
]


def check_reply(scene, level, name, text):
    expect(scene).to_have_attribute("data-rage", str(level))
    expect(scene).to_have_attribute("data-stage", str(min(5, (level + 1) // 2)))
    expect(scene).to_have_attribute("data-cue", name)
    expect(scene.locator(".taunt.curse, .rupture")).to_have_count(0)
    expect(scene.locator(".taunt")).to_have_text(text)


def check_inferno(page, *, silent=False):
    """The short runs without objects, captions, controls or a dismissal gesture."""
    dialog = page.locator("#inferno")
    expect(dialog).to_be_visible(timeout=2000)
    canvas = dialog.locator("canvas.apparitions")
    expect(canvas).to_be_visible()
    assert dialog.evaluate("""d => {
        const r = d.getBoundingClientRect();
        return d.matches(':modal') && r.width >= innerWidth - 1 && r.height >= innerHeight - 1
            && d.children.length === 1 && !d.textContent.trim() && getComputedStyle(d).cursor === 'none';
    }""")
    for _ in range(3):
        page.keyboard.press("Escape")
    page.mouse.click(10, 10)
    page.keyboard.press("Enter")
    expect(dialog).to_be_visible()
    if silent:
        assert dialog.evaluate("d => !d.getAnimations({subtree:true}).length")
    else:
        # Sample the actual canvas. Darkness, physical camera movement and
        # the automatic ending must also work without the network.
        assert canvas.evaluate("""c => {
            const data = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            return !data.some((v,i) => i%4 !== 3 && v !== 0);
        }""")
        page.wait_for_function("""() => {
            const c = document.querySelector('#inferno canvas');
            const data = c.getContext('2d').getImageData(c.width/2-48, c.height/2-48,96,96).data;
            return data.some((v,i) => i%4 !== 3 && v > 30);
        }""", timeout=9500)
        assert canvas.evaluate("""async c => {
            const sample = () => c.getContext('2d').getImageData(c.width/2-64,c.height/2-64,128,128).data;
            const a = sample();
            await new Promise(resolve => setTimeout(resolve,240));
            return sample().some((v,i) => Math.abs(a[i]-v) > 10);
        }""")
    expect(dialog).not_to_be_visible(timeout=42000 if not silent else 5500)
    expect(page.locator("#empty .castle-hit")).to_be_focused()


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

    # Each interruption is a written curse and a separate spoken reply.
    # Check every embedded voice really decodes, even without the network.
    curses = set()
    for level, (name, text) in enumerate(RETALIATION[:-1], 1):
        hit(castle)
        expect(scene.locator(".rupture")).to_have_count(1, timeout=900)
        expect(scene.locator(".vampire")).to_have_count(0)
        curse = scene.locator(".taunt.curse")
        expect(curse).to_be_visible(timeout=900)
        curses.add(curse.inner_text())
        count = 4 + 2 * level
        page.wait_for_function(f"cues.length === {count - 1} && cues.at(-1).started")
        assert page.evaluate("cues.at(-2).node.paused && cues.at(-1).node !== cues.at(-2).node")
        castle.press("Enter")
        check_reply(scene, level, name, text)
        expect(scene.locator(".vampire .blight")).to_have_count(1)
        for selector in (".crown", ".countess-mouth > span"):
            expect(scene.locator(".vampire " + selector)).to_have_count(int(level > 10))
        page.wait_for_function(f"cues.length === {count} && cues.at(-1).started")
        assert page.evaluate("cues.at(-2).node.paused && cues.at(-1).src.startsWith('data:audio/mpeg')")
    assert len(curses) == 19 and "" not in curses
    hit(castle)
    page.wait_for_function("cues.length === 43 && cues.at(-1).started", timeout=2500)
    assert page.evaluate("35.9 < cues.at(-1).node.duration && cues.at(-1).node.duration < 36.1")
    assert page.evaluate("new Set(cues.filter(c => c.node === cues[0].node).map(c => c.src)).size === 23")
    check_inferno(page)
    assert page.evaluate("cues.every(c => c.node.paused)")
    castle.press("Enter")
    page.wait_for_function("cues.at(-1).started")
    cue_count = page.evaluate("cues.length")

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
    for level, (name, text) in enumerate(RETALIATION[:-1], 1):
        castle.click()
        expect(scene.locator(".vampire")).to_have_count(0)
        expect(scene.locator(".taunt.curse")).to_be_visible()
        castle.click()
        check_reply(scene, level, name, text)
    castle.click()
    check_inferno(page, silent=True)
    assert page.evaluate("cues.length === " + str(cue_count) + " && chirps === 0")
    assert scene.evaluate("e => !e.getAnimations({subtree: true}).length")
    expect(page.locator("#tabs .tab")).to_have_count(0)
    page.locator('#empty > button[data-act="quick"]').click()
    page.keyboard.press("Enter")
    expect(scene).to_be_hidden()
    expect(scene.locator(".vampire, .gore, .struck, .rupture")).to_have_count(0)
