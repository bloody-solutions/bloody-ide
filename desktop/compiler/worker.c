// Native transport for the same unimported Blood module as wasm/worker.js.
// The launcher sets cwd to the trusted, packaged runtime, never the project.
// Requests carry source bytes only. No WASI, filesystem or other host imports.
#define _XOPEN_SOURCE 700
#include <wasmtime.h>
#include <libgen.h>
#include <sys/stat.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <inttypes.h>

enum { CAPACITY = 2 * 1024 * 1024, MAX_LIBRARY = 64 * 1024 * 1024 };
typedef struct {
    wasmtime_store_t *store;
    wasmtime_context_t *ctx;
    wasmtime_instance_t instance;
    wasmtime_memory_t memory;
} VM;

static wasm_engine_t *engine;
static wasmtime_module_t *compiler;
static unsigned char *library;
static uint32_t library_size;
static unsigned char input[CAPACITY], output[CAPACITY];

static void reply(const void *data, size_t n) {
    if (printf("%zu\n", n) < 0 || fwrite(data, 1, n, stdout) != n || fflush(stdout))
        exit(1);
}

static void fail(const char *why) {
    fprintf(stderr, "%s\n", why);
    reply(why, strlen(why));
    exit(1);
}

static void check(wasmtime_error_t *error, wasm_trap_t *trap) {
    if (!error && !trap) return;
    wasm_name_t msg;
    if (error) wasmtime_error_message(error, &msg);
    else wasm_trap_message(trap, &msg);
    fprintf(stderr, "%.*s\n", (int)msg.size, msg.data);
    fail("error:Blood compiler failed");
}

static wasmtime_extern_t lookup(VM *vm, const char *name, wasmtime_extern_kind_t kind) {
    wasmtime_extern_t item;
    if (!wasmtime_instance_export_get(vm->ctx, &vm->instance, name, strlen(name), &item)
        || item.kind != kind) fail("error:Missing Blood compiler export");
    return item;
}

static wasmtime_val_t i32(uint32_t n) {
    return (wasmtime_val_t){ .kind = WASMTIME_I32, .of.i32 = (int32_t)n };
}

static uint32_t call(VM *vm, const char *name, const wasmtime_val_t *args, size_t n, int returns) {
    wasmtime_extern_t fn = lookup(vm, name, WASMTIME_EXTERN_FUNC);
    wasmtime_val_t value;
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_func_call(vm->ctx, &fn.of.func, args, n,
                                                &value, returns, &trap);
    check(error, trap);
    wasmtime_extern_delete(&fn);
    if (!returns) return 0;
    if (value.kind != WASMTIME_I32) fail("error:Invalid Blood compiler ABI");
    return (uint32_t)value.of.i32;
}

static void destroy(VM *vm) {
    if (vm->store) wasmtime_store_delete(vm->store);
    *vm = (VM){0};
}

static void start(VM *vm) {
    vm->store = wasmtime_store_new(engine, NULL, NULL);
    if (!vm->store) fail("error:Cannot create compiler instance");
    vm->ctx = wasmtime_store_context(vm->store);
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_instance_new(vm->ctx, compiler, NULL, 0,
                                                   &vm->instance, &trap);
    check(error, trap);
    wasmtime_extern_t mem = lookup(vm, "memory", WASMTIME_EXTERN_MEMORY);
    vm->memory = mem.of.memory;
    wasmtime_extern_delete(&mem);
    call(vm, "__wasm_call_ctors", NULL, 0, 0);
}

// A guest allocation or any call into Blood may grow and relocate memory.
static uint8_t *at(VM *vm, uint32_t ptr, uint32_t len) {
    if (!ptr || (uint64_t)ptr + len > wasmtime_memory_data_size(vm->ctx, &vm->memory))
        fail("error:Invalid compiler memory range");
    return wasmtime_memory_data(vm->ctx, &vm->memory) + ptr;
}

static uint32_t alloc(VM *vm, const uint8_t *src, uint32_t n) {
    wasmtime_val_t args[] = {i32(n ? n : 1), i32(16)};
    uint32_t ptr = call(vm, "blood_alloc", args, 2, 1);
    uint8_t *dest = at(vm, ptr, n);
    if (src && n) memcpy(dest, src, n);
    return ptr;
}

static void release(VM *vm, uint32_t ptr, uint32_t n) {
    wasmtime_val_t args[] = {i32(ptr), i32(n ? n : 1)};
    call(vm, "blood_free", args, 2, 0);
}

static void invoke(VM *vm, unsigned op, uint32_t mode, uint64_t handle, uint32_t n, uint32_t m) {
    uint32_t out = alloc(vm, NULL, CAPACITY);
    uint32_t src = alloc(vm, input, n);
    uint32_t entry = 0, lib = 0, count;
    if (op == 1) {
        entry = alloc(vm, input + n, m);
        lib = alloc(vm, library, library_size);
        wasmtime_val_t args[] = {i32(src), i32(n), i32(entry), i32(m), i32(mode),
                                 i32(out), i32(CAPACITY), i32(lib), i32(library_size)};
        count = call(vm, "bloide_run", args, 9, 1);
    } else if (op == 2) {
        wasmtime_val_t args[] = {i32(src), i32(n), i32(out), i32(CAPACITY)};
        count = call(vm, "bloide_tests", args, 4, 1);
    } else {
        wasmtime_val_t id = { .kind = WASMTIME_I64, .of.i64 = (int64_t)handle };
        wasmtime_val_t args[] = {id, i32(src), i32(n), i32(out), i32(CAPACITY)};
        count = call(vm, "bloide_resume", args, 5, 1);
    }
    if (!count || count > CAPACITY) fail("error:Invalid compiler reply length");
    memcpy(output, at(vm, out, count), count);
    release(vm, out, CAPACITY);
    release(vm, src, n);
    if (entry) release(vm, entry, m);
    if (lib) release(vm, lib, library_size);
    reply(output, count);
}

static void init(void) {
    FILE *f = fopen("./blood.std", "rb");
    if (!f || fseek(f, 0, SEEK_END)) fail("error:Missing Blood standard library");
    long size = ftell(f);
    if (size <= 0 || size > MAX_LIBRARY) fail("error:Invalid library size");
    rewind(f);
    library_size = (uint32_t)size;
    library = malloc(library_size);
    if (!library || fread(library, 1, library_size, f) != library_size)
        fail("error:Cannot load Blood standard library");
    fclose(f);
    wasm_config_t *cfg = wasm_config_new();
    wasmtime_config_max_wasm_stack_set(cfg, 4 * 1024 * 1024);
    engine = wasm_engine_new_with_config(cfg);
    if (!engine) fail("error:Cannot initialise Wasmtime");
    check(wasmtime_module_deserialize_file(engine, "./compiler.cwasm", &compiler), NULL);
    wasm_importtype_vec_t imports;
    wasmtime_module_imports(compiler, &imports);
    if (imports.size) fail("error:Compiler must be import-free");
    wasm_importtype_vec_delete(&imports);
}

int main(int argc, char **argv) {
    // AOT files contain native code. Even an accidental manual launch in
    // a project directory must not load a compiler.cwasm from that folder.
    // The private ELF loader sets /proc/self/exe to itself, so resolve the
    // explicit worker path supplied by Transport.launch before reading cwd.
    char *exe = argc == 1 && strchr(argv[0], '/') ? realpath(argv[0], NULL) : NULL;
    struct stat runtime, cwd;
    if (!exe || stat(dirname(exe), &runtime) || stat(".", &cwd)
        || runtime.st_dev != cwd.st_dev || runtime.st_ino != cwd.st_ino)
        fail("error:Start the compiler from the packaged runtime");
    free(exe);
    init();
    VM run = {0}, parser = {0};
    char header[128];
    while (fgets(header, sizeof header, stdin)) {
        uint64_t op, mode, handle, n, m;
        int end = 0;
        if (sscanf(header, "%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 "%n",
                   &op, &mode, &handle, &n, &m, &end) != 5 || header[end] != '\n'
            || op < 1 || op > 3 || mode > UINT32_MAX || (op != 1 && m)
            || n > CAPACITY || m > CAPACITY - n)
            fail("error:Invalid compiler request");
        if (fread(input, 1, n + m, stdin) != n + m) fail("error:Truncated compiler request");
        if (op == 1) {
            destroy(&parser);
            destroy(&run);
            start(&run);
        } else if (op == 2) {
            if (!parser.store) start(&parser);
        } else if (!run.store) fail("error:Debug instance unavailable");
        invoke(op == 2 ? &parser : &run, (unsigned)op, (uint32_t)mode, handle,
               (uint32_t)n, (uint32_t)m);
        if (op == 1 && mode != 2) destroy(&run);
    }
    destroy(&run);
    destroy(&parser);
    wasmtime_module_delete(compiler);
    wasm_engine_delete(engine);
    free(library);
    return ferror(stdin) ? 1 : 0;
}
