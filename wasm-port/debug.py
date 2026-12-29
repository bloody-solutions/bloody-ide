"""Attach source maps before linking, and let the existing VM yield between instructions."""
from pathlib import Path
import shutil


def once(text, anchor, replacement):
    if text.count(anchor) != 1:
        raise ValueError(f'Blood 0.0.26 source changed at {anchor}')
    return text.replace(anchor, replacement)


def map_sources(h):
    h = once(h, 'priv struct CheckK2Prepared {', '''priv struct CheckK2Prepared {
    sources: Map<blood.link.UnitId, compiler.UnitSource>''')
    h = h.replace('entry_name: str, caps: u32', 'entry_name: str, mut debug: blood.eval.WebDebug, caps: u32')
    h = h.replace('std_files, source, entry_name, caps', 'std_files, source, entry_name, mut debug, caps')
    h = once(h, 'CheckK2Prepared { entry_id, by_name, link, k2 }', '''
    let sources = Map.new<blood.link.UnitId, compiler.UnitSource>()
    if debug.enabled {
        for row in link.units {
            if row.name.pkg == "app" && blood.drive.query_unit_source(sites, row.name, .Lines { dir: "" }) is .Some(info) {
                sources.insert(row.id, move info)
            }
        }
    }
    CheckK2Prepared { entry_id, by_name, link, k2, sources }''')
    # link.place_link_units puts the entry first, then the remaining units in
    # order. Match by unit id (including specialisations), not a symbol string.
    return once(h, '    blood.drive.web_link_main(closed)?', '''
    if debug.enabled && closed.entry is blood.query.BundleEntry.Main { entry_unit, .. } {
        for k in 0..closed.units.len() {
            let at = if k == 0 { entry_unit } else if k <= entry_unit { k - 1 } else { k }
            let info = prep.sources.get_cloned(closed.units[at].id) ?? compiler.UnitSource { file: "", name: "" }
            debug.sources.push(move info)
        }
    }
    blood.drive.web_link_main(closed)?''')


def instrument(up, tree):
    dest = tree / 'compiler/eval'
    here = Path(__file__).parent
    for name in ['web_debug.blood', 'web_locals.blood']:
        shutil.copyfile(here / name, dest / name)
    # value.blood already contains the output capture patch.
    value = dest / 'value.blood'
    value.write_text(once(value.read_text(), 'pub struct Heap {', '''pub struct Heap {
    pub web: WebDebug = WebDebug {},
    priv web_saved: Option<WebRunning> = .None,'''))
    base = up / 'compiler/eval'
    frame = (base / 'interp_frame.blood').read_text()
    (dest / 'interp_frame.blood').write_text(once(frame, 'pub struct EvalFrame {', '''pub struct EvalFrame {
    priv web_line: u32 = 0, priv web_entered: bool = false,
    priv web_origin: u32 = std.u32.MAX,
    priv web_sites: Map<u32, u32> = Map.new(),'''))
    vm = (base / 'vm_exec.blood').read_text()
    vm = once(vm, '    let pending = EvalCallee {}\n    if pc.bb', '''    let pending = EvalCallee {}
    if h.web.enabled && !f.web_entered {
        f.web_entered = true
        if web_stop(h.web, mut f, stack_depth, .None) { return .WebPause }
    }
    if pc.bb''')
    # The trace path flushes the VM's register cache before this hook. Leave
    # the PC on the instruction about to execute and resume that exact frame.
    vm = once(vm, '        let origin = fn_.blocks[bb].insts[ip].origin\n        if clk.trace.on {', '''        let origin = fn_.blocks[bb].insts[ip].origin
        // A scope exit can carry the declaration's source line. A drop
        // is not a second visit to that declaration.
        if h.web.enabled && origin is .Some && !(op is .DropSlot) && web_stop(h.web, mut f, stack_depth, origin) {
            pc.ip = ip
            return .WebPause
        }
        if clk.trace.on {''')
    (dest / 'vm_exec.blood').write_text(vm)
    interp = (base / 'interp.blood').read_text()
    interp = once(interp, 'priv enum EvalStep {', 'priv enum EvalStep {\n    WebPause,')
    interp = once(interp, '    if f.lent_bytes != 0u64 { eval_frame_clear_lent(mut f) }\n    if f.lent.len()', '''    f.web_line = 0
    f.web_entered = false
    f.web_origin = std.u32.MAX
    if f.web_sites.len() != 0 { f.web_sites = Map.new() }
    if f.lent_bytes != 0u64 { eval_frame_clear_lent(mut f) }
    if f.lent.len()''')
    # Share the dispatch loop with normal execution. No duplicated interpreter,
    # program replay, JS stack switching or cross-origin isolation required.
    interp = once(interp, '    let pc = EvalPc {}; let stack: Vec<EvalResume> = []\n    loop {\n        let depth = stack.len() |', '''    let running = WebRunning { f, fib, pool }
    web_dispatch(m, index, mut h, hosts, mut cap, mut bc, mut clk, mut cov, mut deadline,
        entered_const, entry_ck, move running)?
}

priv fn web_dispatch<C: EvalDeadline>(m: compiler.BirModule, index: Vec<Option<u32>>,
    mut h: Heap, hosts: MetaHostTable, mut cap: TraceCapture, mut bc: ByteCode,
    mut clk: EvalClock, mut cov: EdgeCoverage, mut deadline: C, entered_const: bool,
    entry_ck: u64, move running: WebRunning) -> EvalAnswer fails { Trap, Gap }
{
    let WebRunning { f, fib, pool, pc, stack } = move running
    loop {
        let depth = stack.len() |''')
    interp = once(interp, '            EvalStep.Fiber { act } => fiber_act(mut fib, act)', '''            EvalStep.WebPause => {
                h.web_saved = .Some(WebRunning { f, fib, pool, pc, stack })
                break EvalAnswer { value: .Unit, steps: clk.steps }
            }
            EvalStep.Fiber { act } => fiber_act(mut fib, act)''')
    (dest / 'interp.blood').write_text(interp)
