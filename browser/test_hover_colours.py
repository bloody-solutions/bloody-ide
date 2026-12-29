"""Check rendered Blood syntax inside the shared hover and completion cards."""
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator('#editor .cm-content')
    signature = page.locator('#editor .symbol-doc .doc-signature')
    key = page.keyboard
    expect(page.locator('#diagnostics')).to_have_text('Syntax OK')

    def word(parent, name):
        return parent.get_by_text(name, exact=True).first

    def colour(node):
        return node.evaluate('e => getComputedStyle(e).color')

    title = 'fn travel_time(planet: Planet) -> TravelTime'
    line = editor.locator('.cm-line').filter(has_text=title)
    word(line, 'travel_time').hover()
    expect(signature).to_have_text(title)
    if page.viewport_size['width'] >= 1200:
        assert signature.evaluate('el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))')
    colours = {}
    for token in ('fn', 'travel_time', 'planet', 'Planet', '->', 'TravelTime'):
        colours[token] = colour(word(line, token))
        assert colour(word(signature, token)) == colours[token], token
    assert len(set(colours.values())) >= 5, colours

    word(line, 'planet').hover()
    expect(signature).to_have_text('planet: Planet')
    assert colour(word(signature, 'planet')) == colours['planet']
    word(editor, 'light_speed').hover()
    expect(signature).to_have_text('let light_speed: u64')
    assert colour(word(signature, 'light_speed')) == colour(word(editor, 'light_speed'))

    # The variable's definition link can cover the line immediately above.
    page.mouse.move(1, 1)
    key.press('Escape')
    expect(signature).to_have_count(0)
    word(line, 'travel_time').click()
    page.mouse.move(1, 1)
    key.press('F1')
    expect(signature).to_have_text(title)
    assert colour(word(signature, 'travel_time')) == colours['travel_time']
    key.press('Escape')

    # Interpolation uses the same colours as code outside the string. The
    # two planets here are a loop variable and a function parameter.
    key.press('Control+End')
    call = editor.locator('.cm-line').filter(has_text='${describe(planet)}')
    loop = editor.locator('.cm-line').filter(has_text='for planet in')
    label = editor.locator('.cm-line').filter(has_text='return "${planet.name}')
    expect(call.locator('.tok13')).to_have_text(['${', '}'])
    expect(call.locator('.tok12')).to_have_text(r'\n')
    assert colour(word(call, 'describe')) == colours['travel_time']
    local = colour(word(loop, 'planet'))
    assert colour(word(call, 'planet')) == colour(word(label, 'label')) == local
    assert colour(word(label, 'planet')) == colours['planet'] != local
    expect(label.locator('.tok7')).to_have_text(['name', 'hours'])
    word(call, 'planet').hover()
    expect(signature).to_have_text('let planet: Planet')
    key.press('Escape')

    editor.focus()
    key.press('Control+a')
    key.insert_text('namespace trial\nfn main() { std.sys.Stdio.wr')
    key.press('Control+Space')
    expect(page.locator('.cm-completionLabel').first).to_have_text('write_out')
    expect(signature).to_have_text('fn std.sys.Stdio.write_out(bytes: [u8]) fails { std.sys.IoError }')
    assert colour(word(signature, 'bytes')) == colours['planet']
    assert colour(page.locator('.doc-description code .tok8')) == colours['planet']
    assert colour(word(signature, 'write_out')) == colours['travel_time']

    key.press('Escape')
    key.press('Control+a')
    key.insert_text('namespace trial\n/// Example `"<b>🩸</b>"`.\nfn sample() { }')
    word(editor, 'sample').hover()
    expect(signature).to_have_text('fn sample()')
    expect(page.locator('.doc-description code .tok4')).to_have_text('"<b>🩸</b>"')
    expect(page.locator('.doc-description b')).to_have_count(0)

    key.press('Escape')
    key.press('Control+a')
    key.insert_text('namespace trial\n/// Try `"${describe(planet)}"`.\nfn sample(planet: Planet) { }')
    word(editor, 'sample').click()
    key.press('F1')
    code = page.locator('.doc-description code')
    expect(code.locator('.tok3')).to_have_text('describe')
    expect(code.locator('.tok8')).to_have_text('planet')


if __name__ == '__main__':
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'Bloide.html'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        try:
            page = browser.new_page(viewport={'width': 1360, 'height': 850}, offline=True)
            page.set_default_timeout(6000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(source.resolve().as_uri())
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print('Blood colours passed for hover, F1, autocomplete, and inline documentation.')
