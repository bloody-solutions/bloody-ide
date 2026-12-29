"""Show a precise suggestion for a mistyped fn without a second entry error."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator('#editor .cm-content')
    mark = editor.locator('.cm-lintRange-error')
    status = page.locator('#diagnostics')
    key = page.keyboard
    expect(status).to_have_text('Syntax OK')

    def replace(text):
        page.mouse.move(2, 2)
        editor.focus()
        key.press('Control+a')
        key.insert_text(text)
        key.press('Escape')

    head = 'namespace bloide\n// 🩸 local local lfll\n'
    for keyword in ('l', 'f', 'fnn'):
        replace(head + 'pub ' + keyword + ' main() { let local = 1 }')
        expect(mark).to_have_text(keyword)
        expect(status).to_have_text('1 issue')
        mark.dblclick()
        if len(keyword) == 1:
            expect(editor.locator('.cm-selectionMatch')).to_have_count(0)
        mark.hover()
        message = 'Expected `fn` before `main`, found `' + keyword + '`.'
        expect(page.locator('.cm-tooltip-lint')).to_contain_text(message)
        if keyword == 'l':
            page.click('#run-now')
            expect(page.locator('#run-state')).to_have_text('Failed')
            expect(page.locator('#output .location')).to_contain_text('src/main.blood:3')
            expect(page.locator('#output .location')).to_contain_text(message)
            expect(page.locator('#position')).to_contain_text('Ln 3, Col 5')
            expect(status).to_have_text('1 issue')
            page.mouse.move(2, 2)
            mark.hover()
        page.locator('.cm-tooltip-lint .cm-diagnosticAction').filter(has_text='Replace with fn').click()
        expect(editor).to_contain_text('pub fn main()')
        expect(mark).to_have_count(0)
        expect(status).to_have_text('Syntax OK')

    editor.get_by_text('local', exact=True).dblclick()
    expect(editor.locator('.cm-selectionMatch').first).to_be_visible()

    # An unrelated unsupported item isn't evidence of a misspelt function keyword.
    replace(head + 'pub thing main() {}')
    expect(mark).to_have_text('thing')
    mark.hover()
    expect(page.locator('.cm-tooltip-lint')).to_contain_text('unsupported item')
    expect(page.locator('.cm-tooltip-lint .cm-diagnosticAction')).to_have_count(0)


if __name__ == '__main__':
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / 'Bloide.html')
    url = source if source.startswith(('http://', 'https://', 'file:')) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        try:
            page = browser.new_page(viewport={'width': 1360, 'height': 850}, offline=url.startswith('file:'))
            page.set_default_timeout(7000)
            errors = []
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            page.goto(url)
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print('Malformed fn, precise errors, quick fixes, terminal links and selection matching passed.')
