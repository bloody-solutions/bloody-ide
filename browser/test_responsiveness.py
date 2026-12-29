"""Offline large-project checks. Avoid machine-dependent timing assertions."""
from pathlib import Path
import os
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = r"""{
  const files=Array.from({length:100},(_,i)=>({
    path:'src/file_'+i+'.blood',
    text:'namespace bench\n\n'+Array.from({length:i<3?300:3},(_,j)=>
      'pub fn work_'+i+'_'+j+'(x: u64) -> u64 {\n    let y = x + 1\n    y * 100\n}\n\n').join(''),
  }));
  localStorage.setItem('bloide.project.1', JSON.stringify({
    files, tabs:files.slice(0,12).map(f=>f.path), project:'bench',active:files[0].path,prefs:{}
  }));
}"""


def check(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script(fixture)
    page.goto((root / "Bloide.html").as_uri())
    page.evaluate("document.fonts.ready")
    page.wait_for_selector("#diagnostics")
    page.wait_for_function("""() => {
      const c=document.querySelector('#minimap canvas');
      return c.width===Math.round(c.clientWidth*devicePixelRatio) &&
        c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x);
    }""")
    assert page.evaluate("""() => {
      const image=getComputedStyle(document.querySelector('#heartbeat span')).backgroundImage;
      return image.includes('image/svg+xml') && devicePixelRatio === 2;
    }""")
    page.evaluate("""() => {
      window.copies=0;
      const ctx=document.querySelector('#minimap canvas').getContext('2d');
      for(const method of ['drawImage','fillRect','clearRect']) {
        const original=ctx[method].bind(ctx);
        ctx[method]=(...args)=>{ copies++; return original(...args); };
      }
      window.tree=document.querySelector('#tree .file');
      window.first=document.querySelector('#tabs .tab');
      window.editor=document.querySelector('.cm-content');
      window.symbolRow=document.querySelector('#outline .symbol');
      window.mapStart=document.querySelector('#window').style.transform;
    }""")
    # A same-line edit should paint only the affected minimap strip. A
    # fresh raster at the same size must be identical, including edge pixels.
    page.evaluate("""() => {
        const c = document.querySelector('#minimap canvas');
        const proto = CanvasRenderingContext2D.prototype, fill = proto.fillRect;
        window.fills = 0;
        proto.fillRect = function(...args) {
            if (this.canvas.width === c.width) fills++;
            return fill.apply(this,args);
        };
        window.snapshot = () => c.toDataURL();
        window.unedited = snapshot();
    }""")
    page.keyboard.press('Control+Home')
    page.keyboard.insert_text('    ')
    page.wait_for_function('copies>0')
    assert page.evaluate('snapshot() !== unedited && fills>0 && fills<100')
    page.evaluate('window.edited = snapshot(); copies=0')
    page.set_viewport_size({'width':1360,'height':815})
    page.wait_for_function('copies>0')
    page.evaluate('copies=0')
    page.set_viewport_size({'width':1360,'height':845})
    page.wait_for_function('copies>0 && edited === snapshot()')
    page.keyboard.press('Control+z')
    page.wait_for_function('unedited === snapshot()')
    page.evaluate("copies=0;mapStart=document.querySelector('#window').style.transform")
    scroll = page.locator('#editor .cm-scroller')
    scroll.evaluate("s=>s.scrollTop=2240")
    page.wait_for_function("() => document.querySelector('#window').style.transform !== mapStart")
    assert page.evaluate("copies") == 0
    assert page.locator('#outline .symbol').count() < 80
    assert scroll.evaluate("s=>s.scrollTop") > 2000

    def switch(i):
        page.locator(f'#tabs [data-file="{i}"]').evaluate('button=>button.click()')
        expect(page.locator('.tab.active')).to_have_text(f"file_{i}.blood")
        expect(page.locator('.cm-content')).to_have_count(1)
        expect(page.locator('.cm-content')).to_be_focused()

    switch(1)
    switch(2)
    switch(0)
    assert page.evaluate("""editor === document.querySelector('.cm-content') &&
       first === document.querySelector('#tabs .tab') && tree === document.querySelector('#tree .file')""")
    page.wait_for_timeout(200)
    assert scroll.evaluate("s=>s.scrollTop") > 2000
    page.keyboard.press('Control+Home')
    page.keyboard.insert_text('// change\n')
    expect(page.locator('#outline .symbol small').first).to_have_text('4')
    assert page.evaluate("symbolRow === document.querySelector('#outline .symbol')")
    # Exceed the retained view count. Selection and undo belong to the buffer.
    for index in (3, 4, 5, 6, 0):
        switch(index)
    expect(page.locator('#position')).to_have_text('Ln 2, Col 1')
    page.keyboard.press('Control+z')
    expect(page.locator('#outline .symbol small').first).to_have_text('3')
    page.locator('#outline .scroll').evaluate("s=>s.scrollTop=s.scrollHeight")
    last = page.locator('#outline .symbol').last
    expect(last).to_contain_text('work_0_299')
    last.click()
    expect(page.locator('#position')).to_have_text('Ln 1498, Col 8')
    expect(page.locator('#outline .here')).to_contain_text('work_0_299')
    page.keyboard.press('Control+Shift+f')
    page.locator('#searchText').fill('work_1_299')
    expect(page.locator('#matches .hit small')).to_have_text('1498')
    page.locator('#matches .hit').click()
    expect(page.locator('.tab.active')).to_have_text('file_1.blood')
    expect(page.locator('#position')).to_contain_text('Ln 1498,')
    assert not errors, errors
    print('High-DPI heart, minimap reuse, tab state, outline, undo and workspace search passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
        page = browser.new_page(viewport={'width': 1360, 'height': 845}, offline=True,
                                device_scale_factor=2)
        page.set_default_timeout(12000)
        check(page)
        browser.close()
