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
