// Packaging only. Compile the verified, import-free Blood compiler once.
// Target baseline x86-64, independent of the packaging machine's CPU.
#include <wasmtime.h>
#include <stdio.h>
#include <stdlib.h>

static void check(wasmtime_error_t *e) {
    if (!e) return;
    wasm_name_t msg;
    wasmtime_error_message(e, &msg);
    fprintf(stderr, "%.*s\n", (int)msg.size, msg.data);
    exit(1);
}

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    FILE *f = fopen(argv[1], "rb");
    if (!f || fseek(f, 0, SEEK_END)) return 1;
    long n = ftell(f);
    if (n <= 0 || n > 128*1024*1024) return 1;
    rewind(f);
    uint8_t *input = malloc(n);
    if (!input || fread(input, 1, n, f) != (size_t)n) return 1;
    fclose(f);
    wasm_config_t *cfg = wasm_config_new();
    check(wasmtime_config_target_set(cfg, "x86_64-unknown-linux-gnu"));
    wasmtime_config_max_wasm_stack_set(cfg, 4*1024*1024);
    wasmtime_config_cranelift_opt_level_set(cfg, WASMTIME_OPT_LEVEL_SPEED_AND_SIZE);
    wasm_engine_t *engine = wasm_engine_new_with_config(cfg);
    wasmtime_module_t *module = NULL;
    check(wasmtime_module_new(engine, input, n, &module));
    free(input);
    wasm_byte_vec_t code;
    check(wasmtime_module_serialize(module, &code));
    f = fopen(argv[2], "wb");
    if (!f || fwrite(code.data, 1, code.size, f) != code.size || fclose(f)) return 1;
    return 0;
}
