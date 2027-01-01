// Device I/O only. Blood renders mono PCM. One lazy worker owns the
// optional PulseAudio (including PipeWire Pulse) client. Never connect,
// load a plugin or wait for the sound server on the editor thread.
#include <stdint.h>
#if defined(__linux__)
#include <dlfcn.h>
#include <pthread.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

// The optional Linux codec is loaded only for a filmed encounter. It is
// independent of the audio connection, so muted visits still use video.
uint64_t blood_ui_bloide_decode(uint64_t op, const uint8_t *packet, uint64_t len,
                                uint8_t *dst, uint64_t cap) {
    typedef uint64_t Decode(uint64_t, const uint8_t *, uint64_t, uint8_t *, uint64_t);
    static Decode *decode;
    if (!decode) {
        const char *root = getenv("BLOIDE_ASSETS");
        if (op != 1 || !root || root[0] != '/') return 0;
        char path[4096];
        int n = snprintf(path, sizeof path, "%s/films/decoder.so", root);
        if (n <= 0 || (size_t)n >= sizeof path) return 0;
        void *lib = dlopen(path, RTLD_LOCAL | RTLD_NOW);
        if (!lib) return 0;
        decode = (Decode *)dlsym(lib, "bloide_h264");
        if (!decode) { dlclose(lib); return 0; }
    }
    return decode(op, packet, len, dst, cap);
}

enum { BLOIDE_HZ = 24000, BLOIDE_FRAME = BLOIDE_HZ / 100 };
static pthread_mutex_t audio_lock = PTHREAD_MUTEX_INITIALIZER;
static struct {
    float cue[BLOIDE_HZ / 4], beat[BLOIDE_HZ];
    unsigned next, end, phase;
    int running, repeat, pending;
    char voice[32];
} audio_out;

// Stable libpulse-simple ABI. No dependency on system headers or a running
// daemon to build the app, launch a window or run automated tests.
typedef struct { int format; uint32_t rate; uint8_t channels; } AudioSpec;
typedef struct { uint32_t maxlength, tlength, prebuf, minreq, fragsize; } AudioBuffer;
typedef void *AudioOpen(const char *, const char *, int, const char *, const char *,
                        const AudioSpec *, const void *, const AudioBuffer *, int *);
typedef int AudioWrite(void *, const void *, size_t, int *);
typedef void AudioFree(void *);
typedef int AudioFlush(void *, int *);

// Only the worker touches voice files or the audio device. The host
// receives a bounded asset key, never a project path or an audio URL.
static FILE *open_voice(const char *id) {
    const char *root = getenv("BLOIDE_ASSETS");
    if (!root || !*id) return NULL;
    char path[4096];
    int n = snprintf(path, sizeof path, "%s/voices/%s.pcm", root, id);
    return n > 0 && (size_t)n < sizeof path ? fopen(path, "rb") : NULL;
}

static void *audio_worker(void *arg) {
    (void)arg;
    // Keep the dynamic client mapped across worker lifetimes. Pulse can
    // register process-lifetime callbacks when a stream is first opened.
    static void *client;
    if (!client) client = dlopen("libpulse-simple.so.0", RTLD_LOCAL | RTLD_NOW);
    AudioOpen *open_stream = client ? (AudioOpen *)dlsym(client, "pa_simple_new") : NULL;
    AudioWrite *submit = client ? (AudioWrite *)dlsym(client, "pa_simple_write") : NULL;
    AudioFree *release = client ? (AudioFree *)dlsym(client, "pa_simple_free") : NULL;
    AudioFlush *flush = client ? (AudioFlush *)dlsym(client, "pa_simple_flush") : NULL;
    const AudioSpec spec = {5 /* PA_SAMPLE_FLOAT32LE */, BLOIDE_HZ, 1};
    const AudioBuffer buffer = {UINT32_MAX, 4 * BLOIDE_FRAME * sizeof(float), UINT32_MAX,
                                BLOIDE_FRAME * sizeof(float), UINT32_MAX};
    void *stream = open_stream && submit && release
        ? open_stream(NULL, "Bloide", 1 /* PA_STREAM_PLAYBACK */, NULL, "Interface",
                      &spec, NULL, &buffer, NULL) : NULL;
    FILE *voice = NULL;
    unsigned idle = 0;
    while (stream) {
        float block[BLOIDE_FRAME] = {0};
        pthread_mutex_lock(&audio_lock);
        if (audio_out.pending) {
            char id[sizeof audio_out.voice];
            memcpy(id, audio_out.voice, sizeof id);
            audio_out.pending = 0;
            pthread_mutex_unlock(&audio_lock);
            if (voice) {
                fclose(voice);
                if (flush) flush(stream, NULL);
            }
            voice = open_voice(id);
            pthread_mutex_lock(&audio_lock);
        }
        if (voice || audio_out.pending || audio_out.repeat || audio_out.next < audio_out.end) idle = 0;
        else if (++idle > 65) {
            audio_out.running = 0;
            pthread_mutex_unlock(&audio_lock);
            release(stream);
            return NULL;
        }
        for (unsigned i = 0; i < BLOIDE_FRAME; ++i) {
            if (audio_out.repeat) {
                block[i] = audio_out.beat[audio_out.phase];
                audio_out.phase = (audio_out.phase + 1) % BLOIDE_HZ;
            }
            if (audio_out.next < audio_out.end) block[i] += audio_out.cue[audio_out.next++];
        }
        pthread_mutex_unlock(&audio_lock);
        if (voice) {
            int16_t pcm[BLOIDE_FRAME];
            size_t n = fread(pcm, sizeof *pcm, BLOIDE_FRAME, voice);
            for (size_t i = 0; i < n; ++i) {
                float sample = block[i] + pcm[i] / 32768.0f;
                block[i] = sample < -1 ? -1 : sample > 1 ? 1 : sample;
            }
            if (n < BLOIDE_FRAME) { fclose(voice); voice = NULL; }
        }
        if (submit(stream, block, sizeof block, NULL) < 0) break;
    }
    if (voice) fclose(voice);
    if (stream) release(stream);
    pthread_mutex_lock(&audio_lock);
    audio_out.running = 0;
    audio_out.next = audio_out.end;
    audio_out.pending = 0;
    pthread_mutex_unlock(&audio_lock);
    return NULL;
}

static int start_audio_locked(void) {
    if (!audio_out.running) {
        pthread_t thread;
        if (!pthread_create(&thread, NULL, audio_worker, NULL)) {
            audio_out.running = 1;
            pthread_detach(thread);
        }
    }
    return audio_out.running;
}

uint64_t blood_ui_bloide_voice(const uint8_t *id, uint64_t n) {
    if (n >= sizeof audio_out.voice || (n && !id)) return 0;
    for (uint64_t i = 0; i < n; ++i) {
        uint8_t c = id[i];
        if ((c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '-') return 0;
    }
    pthread_mutex_lock(&audio_lock);
    if (n) memcpy(audio_out.voice, id, n);
    audio_out.voice[n] = 0;
    int queued = !n || start_audio_locked();
    audio_out.pending = audio_out.running;
    pthread_mutex_unlock(&audio_lock);
    return queued;
}

// Loop receives exactly one second of PCM. An empty loop stops it without
// touching the one-shot channel. All samples are copied before returning.
uint64_t blood_ui_bloide_audio(uint64_t loop, const float *data, uint64_t count) {
    if ((count && !data) || (loop ? (count && count != BLOIDE_HZ) : count > BLOIDE_HZ / 4)) return 0;
    pthread_mutex_lock(&audio_lock);
    if (loop) {
        audio_out.repeat = count != 0;
        audio_out.phase = 0;
        if (count) memcpy(audio_out.beat, data, count * sizeof(*data));
    } else {
        audio_out.next = 0;
        audio_out.end = (unsigned)count;
        if (count) memcpy(audio_out.cue, data, count * sizeof(*data));
    }
    uint64_t queued = !count || start_audio_locked();
    pthread_mutex_unlock(&audio_lock);
    return queued;
}
#else
uint64_t blood_ui_bloide_voice(const uint8_t *id, uint64_t n) {
    (void)id; (void)n;
    return 0;
}
uint64_t blood_ui_bloide_decode(uint64_t op, const uint8_t *packet, uint64_t len,
                                uint8_t *dst, uint64_t cap) {
    (void)op; (void)packet; (void)len; (void)dst; (void)cap;
    return 0;
}
uint64_t blood_ui_bloide_audio(uint64_t loop, const float *data, uint64_t count) {
    (void)loop; (void)data; (void)count;
    return 0;
}
#endif
