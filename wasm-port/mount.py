"""Switch the in-memory K2 driver from source fixtures to the sealed std image."""
from debug import once


def mount_std(h):
    h = h.replace('std_files: Vec<(str, str)>', 'library: [u8]')
    h = h.replace('std_files, source,', 'library, source,')
    a = h.index('    if std_files.len() != 0 {')
    h = h[:a] + h[h.index('    let app_meta = ', a):]
    h = once(h, 'let edits = try {', 'let std_pkgs = try {')
    h = once(h, 'blood.drive.ImportFault.Rejected(fs) =>', '''blood.eval.Gap { what } => fail blood.eval.Gap { what }
        blood.drive.ImportFault.Rejected(fs) =>''')
    h = once(h, 'blood.drive.import_query_edits(mut owner, blood.drive.QueryStd {}, delta, .WhenClean, [], 1, names.clone(), mut registry, mut sites)?',
             'blood.drive.web_std(mut owner, library, delta, names, mut registry, mut sites)?')
    a = h.index('    let _ = try { blood.query.ingest_k2(')
    h = h[:a] + '''    for meta in std_pkgs {
        names.insert(meta.id, meta.root.clone())
        pkgs.push(meta.clone())
    }
    let catalog = blood.drive.web_catalog(mut owner, registry)?
''' + h[h.index('    let by_name =', a):]
    h = once(h, 'let target = blood.query.close_target(mut ctx)?',
             'let target = blood.query.close_target(mut ctx)?\n        target.runtime = []')
    # No later browser job consumes the writer's selection cache. Publishing
    # a one-shot query would serialise and validate the entire library again.
    h = once(h, 'blood.query.QuerySession.check(move owner, req)',
             'blood.query.QuerySession.inspect(move owner, req)')
    h = once(h, 'blood.drive.qv2_runtime(mut owner, registry, target0)',
             'blood.drive.qv2_close_target_runtime(mut owner, registry, sites, move target0)')
    return once(h, '/// `std_files` are `(leaf, source)` files mounted under a `trust: .Std` package when non-empty.',
                '/// The sealed library comes exclusively from the packaged WASM module.')


def vm_link(up, tree):
    """Use Blood's VM linking policy for the selected program and tests.

    Keep the signed runtime catalogue for type checking, baking and unit
    validation. Native entry wrappers are never emitted in the browser.
    Explicit calls still enter the normal transitive closure, and the final
    BIR linker still checks helpers required by the VM itself (task boxes).
    """
    def patch(name, transform):
        path = 'compiler/' + name + '.blood'
        (tree / path).write_text(transform((up / path).read_text()))

    def link(s):
        start = s.index('fn stage_link_with_budget<')
        header, body = s[:start], s[start:]
        body = once(body, '''let target = close_target(mut ctx)?
    if product.subject is .Group(digest)''', '''let target = close_target(mut ctx)?
    target.runtime = []
    if product.subject is .Group(digest)''')
        # The VM passes a Tape directly and never calls the native test CLI's
        # five std.rt.prop_* helpers. Don't add their C support to the link.
        return header + once(body, 'let prop_checked = false', 'let prop_checked = true')

    patch('query/close', link)
    patch('query/closed_bundle', lambda s: once(s,
        'let missing = finish_unmet_runtime(units.view_of(), .None, bound, nominals)?',
        '''let unmet = finish_unmet_runtime(units.view_of(), .None, bound, nominals)?
    let missing: Vec<str> = [n.clone() for n in unmet if blood.link.rt_is_task_box_helper(n)]'''))
    patch('runner/test_exec', lambda s: once(s, 'blood.link.UnitFaults.Gap, .Require, prog.nominal_keys',
                                            'blood.link.UnitFaults.Gap, .OmitImplicit, prog.nominal_keys'))
