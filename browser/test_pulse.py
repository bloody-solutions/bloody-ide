"""Verify the bundled UI's opt-in heartbeat with the real browser audio clock."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright


def verify(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    # Inspect the actual samples passed to Web Audio without altering playback.
    page.add_init_script("""
        window.played = [];
        window.audioContexts = [];
        window.AudioContext = class extends window.AudioContext {
            constructor(opts) {
                super(opts);
                audioContexts.push(this);
            }
            createBufferSource() {
                const node = super.createBufferSource();
                const start = node.start.bind(node);
                node.start = when => {
                    const data = node.buffer.getChannelData(0);
                    const rate = node.buffer.sampleRate;
                    function peak(t, end) {
                        let pk = 0;
                        for (let i=Math.floor(t*rate); i<Math.floor(end*rate); i++)
                            pk = Math.max(pk, Math.abs(data[i]));
                        return pk;
                    }
                    played.push({when, span:node.buffer.duration, loop:node.loop, end:node.loopEnd, first:peak(0,.15), second:peak(.25,.39),
                        gap:peak(.2,.25), tail:peak(.41,1)});
                    start(when);
                };
                return node;
            }
        };
    """)
    page.goto((Path(__file__).resolve().parents[1] / "Bloide.html").as_uri())
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    button, altar = page.locator("#heartbeat"), page.locator("#altar")
    for item in [button, altar]:
        expect(item).to_be_visible()
        expect(item).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("!audioContexts.length")
    page.wait_for_function("""() => {
        const a = document.getAnimations().filter(a =>
            ['heart-throb','systole','contraction'].includes(a.animationName));
        return a.length === 3 && a.every(b => b.currentTime != null &&
            Math.abs(b.currentTime - a[0].currentTime) < 40);
    }""")
    altar.click()
    expect(button).to_have_attribute("aria-pressed", "true")
    page.wait_for_function("() => played.length > 0 && audioContexts[0].currentTime > played[0].when + 2.3")
    beats = page.evaluate("played")
    for beat in beats:
        assert 0.01 < beat['first'] < 0.3 and 0.01 < beat['second'] < 0.2
        assert beat['tail'] == beat['gap'] == 0
        assert beat['loop'] and beat['end'] == beat['span'] == 1, beat
    assert len(beats) == 1, beats
    page.keyboard.press("Control+Shift+Enter")
    page.wait_for_function("audioContexts[0].state === 'suspended'")
    page.keyboard.press("Control+Shift+Enter")
    page.wait_for_function("audioContexts[0].state === 'running'")
    button.click()
    expect(altar).to_have_attribute("aria-pressed", "false")
    page.wait_for_function("audioContexts[0].state === 'closed'")
    page.emulate_media(reduced_motion="reduce")
    button.click()
    page.wait_for_function("audioContexts.length > 1 && audioContexts[1].state === 'running'")
    assert not page.evaluate("""document.getAnimations().some(a=>
        ['heart-throb','systole','contraction'].includes(a.animationName))""")
    page.reload()
    expect(button).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("!audioContexts.length")
    assert not errors, errors
    print("Both hearts, opt-in audio, double beat, focus, mute, reduced motion and reload passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        page = browser.new_page(viewport={"width": 1360, "height": 845})
        page.set_default_timeout(12000)
        page.context.set_offline(True)
        verify(page)
        browser.close()
