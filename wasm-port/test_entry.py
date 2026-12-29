"""Allow a single named Blood test as a VM entry, without rewriting the source."""


def adapt_tests(d):
    # A member link request for a test yields a closed one-case test bundle.
    # Select its real entry, not the generated multi-test dispatch function
    # (whose ABI expects an index and optional property-test arguments).
    anchor = '=> prog.units[entry_unit].unit.id,'
    assert d.count(anchor) == 1
    return d.replace(anchor, anchor + '''
        blood.query.BundleEntry.Tests { cases, .. } => {
            if cases.len() != 1 { fail blood.eval.Gap { what: "expected a single test" } }
            cases[0].run_id
        },
        ''')


def case_plan(h):
    """Keep the original declaration's seed and trial count with the K2 products."""
    from debug import once
    h = once(h, 'priv struct CheckK2Prepared {', '''priv struct CheckK2Prepared {
    prop: Option<blood.PropMeta>''')
    h = once(h, 'caps: u32 = 0) -> CheckK2Prepared', 'caps: u32 = 0, campaign: bool = false) -> CheckK2Prepared')
    h = once(h, 'let prod = blood.query.member_product(entry_id, .Link)', '''let prop: Option<blood.PropMeta> = .None
    if campaign {
        for row in catalog {
            if row.id == entry_id {
                prop = blood.drive.web_prop(mut owner, entry_id, row.name)?
                break
            }
        }
    }
    let prod = blood.query.member_product(entry_id, .Link)''')
    return once(h, 'CheckK2Prepared { entry_id, by_name, link, k2, sources }',
                'CheckK2Prepared { entry_id, by_name, link, k2, sources, prop }')


PROP_META = '''
pub fn web_prop(mut owner: blood.store_v2.Session, id: blood_core.DefId, name: blood_core.DefName) -> Option<blood.PropMeta> needs { std.sys.Fs } fails { blood.eval.Gap } {
    let meta = try { k2_test_meta(mut owner, id, name)? } catch {
        _ => fail blood.eval.Gap { what: "invalid property metadata" }
    }
    if meta is .Some(m) { m.prop } else { .None }
}
'''
