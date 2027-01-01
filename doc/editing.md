# Editing

Use the **Back** and **Forward** arrows beside the tabs or press **Alt+Left** and **Alt+Right** to revisit files, definitions, search matches and diagnostics. A new jump after going back starts a new path.

Close all tabs in **Blood Dracula** to see the animated castle. The animation continues in **Focus mode** (Ctrl+Shift+Enter) and stops when you open a file. Turn off **Dracula animations** in **Editor settings** or enable reduced motion on your device for the still version. The side buttons, Run and Debug have short arcade sounds in this theme. **Dracula button sounds** controls these effects and the welcome screen audio separately from the heartbeat.

Click the castle to summon the Countess. Interrupt her with another click to see a burst of blood and a curse. Summon her again to hear her reply. The first 19 interruptions each have a different curse and voice line. Her eyes turn violet and veins spread across her face. From level 11, horns grow through her hair and the teeth between her two original fangs become jagged and bloodstained. Letting her finish calms her by one level. A bat strike changes her next calm reply. Opening a file resets the encounter.

The twentieth interruption cuts to black and starts a **36-second horror short** with sudden scares and stereo sound. No controls appear. It plays automatically, pauses in a background tab and returns focus to the castle at the end. Blood schedules the twenty cuts. The film works offline. Turn off **Dracula button sounds** to mute it. Reduced motion replaces the moving camera and jump scares with a brief still.

The Pages build embeds the first laugh. On later visits a short transparent sequence animates as the selected film loads. She fades in and out unless you interrupt her. If playback stalls at startup, Bloide switches to the embedded performance after 750 ms for angry replies or 1.5 seconds for ordinary visits. The 64 films include 12 dedicated angry replies. Eight other performances also feature in the escalation. Standalone HTML and offline mode include the angry responses plus four ordinary performances. Reduced motion uses a still portrait, captions and a brief static splash. **Dracula button sounds** controls the voices and impact sound.

The `*.rgba.mp4` clips pack two matching 392 x 326 planes into each 392 x 652 frame. The upper half contains straight colour and the lower half contains the greyscale opacity mask. Bloide composites the decoded portrait over the live landscape. Keep both planes in the same frame when replacing a performance so dropped frames cannot separate the hair or hand from its mask.

The hair edge is stabilised before encoding. Smooth the tracked contour across seven frames, then filter the premultiplied colour and opacity together across five frames at the rim. Keep the centre of the face and the hand out of the filter, and preserve the original fade timing.

Click inside the code and hold **Ctrl** while scrolling down to enlarge the text or up to shrink it. On macOS, Command works too. Bloide saves the size locally across editor tabs. You can also choose it in **Editor settings**.

Use **Edit** or right-click the code to format the **selection** (Ctrl+Alt+F), **document** (Shift+Alt+F) or **project**. Project formatting includes unopened Blood files and skips malformed files. One undo reverses the whole operation. Bloide's formatter uses your indent size and keeps comments and string contents intact.

**Save** (Ctrl+S or Command+S) immediately saves the workspace in this browser and formats the active Blood file by default. Turn off **Format on save** in Editor settings for manual formatting only. Background autosave never reformats your work.

For a copy on disk, open the arrow beside **Save** and choose **Download file** or **Export project as ZIP**. These commands export the current contents without formatting them. If browser storage is full or unavailable, export before closing the tab.

## Generic functions and Option

Hover a parameter to see the name of its function in the same colour as in the editor. Hover a type parameter to see its declaration. Ctrl+click jumps to it and F2 renames it within its scope. When you write an unbound `Some(x)`, Bloide underlines the call in the current file, even inside a function that nobody calls. Hover or right-click **Some** and choose **Qualify as Option.Some**. Patterns such as `.Some(x) => x` stay intact.

**Run**, **Check**, **Run tests** and **Debug** use the same Blood compiler for generic functions, structs and enums, custom trait bounds, exhaustive matching and ownership checks. Each command checks the code reachable from its selected entry point. For example, an invalid call inside a test is reported by **Run tests** even when it is unreachable from `main`.

A generic function returning a value of type `T` can accept a fallback of that same type. Use `move` on parameters whose ownership the function takes.

```blood
fn proot<T>(move tata: Option<T>, move fallback: T) -> T {
    match tata {
        .Some(x) => x
        .None => fallback
    }
}

test "fallback" {
    assert proot(Option.Some(42i32), 0i32) == 42i32
    assert proot<i32>(Option.None, 7i32) == 7i32
}
```
