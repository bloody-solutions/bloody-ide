"""Generate a local build tree from a clean Blood v0.0.26 checkout."""
from pathlib import Path
import sys, shutil
from debug import instrument, map_sources, once
from mount import mount_std, vm_link
from test_entry import adapt_tests, case_plan, PROP_META
here = Path(__file__).parent.resolve()
up = Path(sys.argv[1]).resolve()
tree = Path(sys.argv[2]).resolve()
tree.mkdir(parents=True, exist_ok=True)
assert tree != up
for part in ['compiler','pkg/core','pkg/diff','pkg/binfmt','pkg/verify','std']:
    if not (tree/part).exists():
        shutil.copytree(up/part,tree/part,ignore=shutil.ignore_patterns('*_tests.blood','*_spec.blood'))
shutil.copyfile(up/'package.blood',tree/'package.blood')
(tree/'workspace.blood').write_text('Workspace { members: ["std", "compiler", "pkg/*", "web"] }\n')
def portion(name,begin,end):
    s=(up/'compiler'/name).read_text()
    return s[s.index(begin):s.index(end,s.index(begin))]
# Blood's own in-memory compilation path. Reuse its test entry adapters,
# linked against the normal (non-test) compiler and standard library.
h=portion('check/try_catch_join_e2e_tests.blood','namespace blood.check;', '/// Load, check, close, link, and run')
h=h.replace('blood.drive_core.host_target_triple()', '"wasm32-unknown-unknown"')
h=h.replace('check_k2_', 'web_k2_').replace('link_test_main', 'web_link_main').replace('evidence_request()', 'web_request()')
# User units stay separate, including file-private names. The input driver
# rejects NULs before joining units. Never derive paths from the project.
op='ops.push(.Upsert { unit: blood.ingest.SourceUnit { path: "src/app.blood", batch: "app", text: source.clone() } })'
assert h.count(op)==1
h=h.replace(op,r'''let units = source.split("\0")
    for i in 0..units.len() {
        ops.push(.Upsert { unit: blood.ingest.SourceUnit { path: "src/part$i.blood", batch: "app", text: units[i].clone() } })
    }''')
# Resolve diagnostics while the compiler still owns its names and source maps.
anchor='first_fault = .Some(blood.drive_core.Fault'
assert h.count(anchor)==1
h=h.replace(anchor, """if f.why is blood.drive.Why.Rejected { diags } && diags.len() != 0 &&
                        (diags[0].code is blood.Code.TypeMismatch || diags[0].code is blood.Code.TraitImpl ||
                         diags[0].code is blood.Code.MovedReadParam || diags[0].code is blood.Code.UseAfterMove ||
                         diags[0].code is blood.Code.NonExhaustiveMatch) {
                        fail blood.drive.web_issue(mut cs, sites, issue.member, item, diags[0])
                    }
                    """+anchor)
h=h.replace("blood.drive.CloseFault, NotFound", "blood.drive.WebIssue, blood.drive.CloseFault, NotFound")
shutil.copyfile(here/'web_issues.blood',tree/'compiler/drive/web_issues.blood')
shutil.copyfile(here/'web_std.blood',tree/'compiler/drive/web_std.blood')
(tree/'compiler/check/web_host.blood').write_text(mount_std(case_plan(map_sources(h))) + (here/'web_cases.blood').read_text())
vm_link(up, tree)
d=portion('drive/defer_e2e_tests.blood','namespace blood.drive;', 'priv fn dfr_run_entry')
d+= 'pub '+portion('drive/query_v2_tests.blood','fn evidence_request()', '\ntest "')
d=once(d, 'blood.link.UnitFaults.Refuse, .Require, prog.nominal_keys',
       'blood.link.UnitFaults.Refuse, .OmitImplicit, prog.nominal_keys')
(tree/'compiler/drive/web_host.blood').write_text(adapt_tests(d + PROP_META).replace('link_test_main','web_link_main').replace('evidence_request()', 'web_request()'))
(tree/'compiler/eval/web_host.blood').write_text('''namespace blood.eval
pub fn web_entry(m: compiler.BirModule) -> u32 fails { Gap } { eval_module_entry(m)? }
pub fn web_string(h: Heap, v: Val) -> str fails { Gap } { heap_str_to_owned(h, v)? }
''')
(tree/'web').mkdir(exist_ok=True)
(tree/'web/package.blood').write_text('''Package {
    name: "bloide-wasm"
    src: "."
    entry: "bloide_wasm.root"
    deps: [Dep { name: "blood", caps: [.Net] }]
    caps: [.Net]
    ffi: Ffi { symbols: ["bloide_*"] }
}
''')
shutil.copyfile(here/'bridge.blood',tree/'web/bridge.blood')

# No changes to the upstream checkout. Patch the VM in the scratch tree.
import subprocess
for f in ['value.blood', 'value/gc.blood', 'vm_fibers.blood', 'vm_fibers/cstr.blood']:
    shutil.copyfile(up/'compiler/eval'/f,tree/'compiler/eval'/f)
runner='compiler/runner/selected_test_exec.blood'
(tree/runner).write_text(once((up/runner).read_text(), 'let max_steps = vm_step_budget(t, p, prog.units.len())', 'let max_steps = 2000000u64'))
subprocess.run(['patch','-s','-p1','-i',str(here/'output.patch')],cwd=tree,check=True)

shutil.copyfile(here/'test_list.blood',tree/'web/test_list.blood')
instrument(up, tree)
