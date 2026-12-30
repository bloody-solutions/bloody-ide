"""Exercise the Blood editor via the real browser input and selection APIs."""

from playwright.sync_api import expect


def exercise(page):
    editor = page.locator('#editor [data-engine="blood"] .cm-content')
    editor.focus()
    keyboard = page.keyboard
    rows = editor.locator(".cm-line")
    keyboard.press("Control+a")
    # Keep the caret inside a styled token through repeated inserts, deletes
    # and UTF-16 boundaries. Check the browser selection as well as the model.
    keyboard.insert_text("namespace test")
    keyboard.press("ArrowLeft")
    keyboard.press("ArrowLeft")
    for action, prefix in [("a", "tea"), ("bc", "teabc"), ("Backspace", "teab"),
                           ("🌒", "teab🌒"), ("n", "teab🌒n"), ("Backspace", "teab🌒")]:
        if action == "Backspace":
            keyboard.press(action)
        else:
            keyboard.insert_text(action)
        expect(rows.first).to_have_text("namespace " + prefix + "st")
        before = rows.first.evaluate("""row => {
            const s = getSelection(), range = document.createRange();
            range.setStart(row, 0);
            range.setEnd(s.focusNode, s.focusOffset);
            return s.isCollapsed && range.toString();
        }""")
        assert before == "namespace " + prefix, before
    keyboard.press("Control+a")
    # Start with fewer rows than the window threshold and jump past it in one edit.
    doc = "\n".join(f"// note {i}" for i in range(5000))
    keyboard.insert_text(doc)
    expect(rows.last).to_have_text("// note 4999")
    assert rows.count() < 120, rows.count()
    keyboard.insert_text("🌒")
    expect(rows.last).to_have_text("// note 4999🌒")
    keyboard.press("Backspace")
    expect(rows.last).to_have_text("// note 4999")
    keyboard.press("Control+Home")
    expect(rows.first).to_have_text("// note 0")
    keyboard.press("Control+Shift+End")
    expect(rows.last).to_have_text("// note 4999")
    copied = editor.evaluate("""el => {
        const data = new DataTransfer();
        el.dispatchEvent(new ClipboardEvent("copy",{cancelable:true,clipboardData:data}));
        return data.getData("text/plain");
    }""")
    assert copied == doc, len(copied)
    keyboard.insert_text("// hello\n// hello")
    expect(rows).to_have_text(["// hello", "// hello"])
    keyboard.press("Control+z")
    expect(rows.last).to_have_text("// note 4999")
    keyboard.press("Control+Shift+z")
    expect(rows).to_have_text(["// hello", "// hello"])
    keyboard.press("Control+Home")
    keyboard.press("End")
    keyboard.press("Control+d")
    keyboard.press("Control+d")
    keyboard.insert_text("world!")
    expect(rows).to_have_text(["// world!", "// world!"])
    keyboard.press("Backspace")
    expect(rows).to_have_text(["// world", "// world"])
    keyboard.press("Escape")
    keyboard.press("Control+f")
    panel = page.locator("#editor .cm-search")
    panel.locator("input[name=search]").fill("world")
    panel.locator("input[name=replace]").fill("Blood")
    panel.locator("[name=replaceAll]").click()
    expect(rows).to_have_text(["// Blood", "// Blood"])
    panel.locator("[name=close]").click()
    keyboard.press("Control+z")
    expect(rows).to_have_text(["// world", "// world"])
    keyboard.press("Control+End")
    # The browser applies composition updates until a single committed edit.
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.imeSetComposition", {"text": "あ", "selectionStart": 1, "selectionEnd": 1})
    cdp.send("Input.insertText", {"text": "愛"})
    expect(rows.last).to_have_text("// world愛")
    keyboard.press("Control+z")
    expect(rows.last).to_have_text("// world")
    cdp.detach()
