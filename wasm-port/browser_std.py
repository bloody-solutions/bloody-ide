"""Prepare the guest std workspace for the Bloide VM, from pristine Blood 0.0.26.

Run blood --db /path/to/db build --std-store /path/to/empty-store from
the generated workspace. Only the guest uses this sysroot. The compiler
itself must always be built with the unmodified host standard library.
"""

from argparse import ArgumentParser
from pathlib import Path
import shutil


# The VM has no descriptors. Capture both streams on the VM heap,
# using the upstream service defaults for progress and SIGPIPE handling.
STDIO = r'''/// Browser streams. The VM intercepts web_capture in output.patch.
pub fn std.sys.web_capture(bytes: [u8]) { assert false }

pub layer std.sys.SystemStdio: std.sys.Stdio {
    fn read_in(mut into: std.bytes.Bytes) -> u64 fails { std.sys.IoError } {
        let _ = into
        0u64
    }
    fn read_in_max(mut _into: std.bytes.Bytes, _max_bytes: u64) -> u64 fails { std.sys.IoError } {
        0u64
    }
    fn write_out(bytes: [u8]) fails { std.sys.IoError } { std.sys.web_capture(bytes) }
    fn write_err_bytes(bytes: [u8]) fails { std.sys.IoError } { std.sys.web_capture(bytes) }
    fn eprintln(s: str) { std.sys.web_capture(s); std.sys.web_capture("\n") }
    fn is_tty(fd: i32) -> bool {
        let _ = fd
        false
    }
}

'''

# One heap per property trial. Instead of native locks, keep the state,
# checkout counter and busy flag together in one GC-rooted VM cell. The
# Tape itself must survive moves so the VM retains its replay identity.
GEN_OPEN = '''pub linear struct std.gen.Handle { priv id: u64 }

/// The VM stores one state per trial and traps on a second open or a missing put.
pub fn std.gen.web_take() -> (std.gen.State, u64, bool) {
    assert false
    (gen_empty_state(), 0, false)
}
pub fn std.gen.web_put(move slot: (std.gen.State, u64, bool)) { assert false }

pub fn std.gen.open(move state: std.gen.State) -> std.gen.Handle {
    std.gen.web_put(move (move state, 0u64, false))
    std.gen.Handle { id: 1 }
}

'''
GEN_CLOSE = '''pub fn std.gen.close(move handle: std.gen.Handle) -> std.gen.State {
    let std.gen.Handle { id } = move handle
    let (st, _, busy) = std.gen.web_take()
    assert id == 1 && !busy
    move st
}

pub layer std.Gen.Memory(handle: std.gen.Handle): std.Gen {
    fn take_tape() -> (std.Tape, u64) {
        let (st, counter, busy) = std.gen.web_take()
        assert handle.id == 1 && !busy
        let owned = move st.tape
        st.tape = std.tape.fresh(0)
        let token = counter + 1u64
        std.gen.web_put(move (move st, token, true))
        (move owned, token)
    }
    fn put_tape(move tape: std.Tape, token: u64) {
        let (st, counter, busy) = std.gen.web_take()
        assert busy && token == counter
        st.tape = move tape
        std.gen.web_put(move (move st, counter, false))
    }
    fn sometimes(label: str, cond: bool) {
        let (st, counter, busy) = std.gen.web_take()
        assert !busy
        std.gen.record_sometimes(mut st.events, label, cond)
        std.gen.web_put(move (move st, counter, false))
    }
}

'''


def splice(text: str, begin: str, end: str, replacement: str) -> str:
    if text.count(begin) != 1 or text.count(end) != 1:
        raise ValueError(f"Expected Blood 0.0.26 source around {begin!r}")
    return text[:text.index(begin)] + replacement + text[text.index(end, text.index(begin)):]


def prepare(upstream: Path, dest: Path) -> None:
    if dest.is_relative_to(upstream):
        raise ValueError("Choose a scratch directory outside the upstream checkout")
    src = upstream / "std"
    host = splice(
        (src / "sys/host.blood").read_text(),
        "/// The machine's standard streams:",
        "/// `e` labelled with `label`",
        STDIO,
    )
    gen = (src / "gen.blood").read_text()
    gen = splice(gen, "priv struct GenInner {", "@prelude\npub service std.Gen", "")
    gen = splice(gen, "/// Linear handle to one", "/// Swaps `tape`", GEN_OPEN)
    gen = splice(gen, "/// Consumes `handle`, traps", "/// Records one `sometimes`", GEN_CLOSE)
    # The root workspace vouches for std/package.blood's .Std trust.
    shutil.copytree(src, dest / "std", ignore=shutil.ignore_patterns("*_tests.blood"))
    (dest / "workspace.blood").write_text('Workspace { members: ["std"] }\n')
    (dest / "std/sys/host.blood").write_text(host)
    (dest / "std/gen.blood").write_text(gen)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    prepare(args.upstream.resolve(), args.destination.resolve())
