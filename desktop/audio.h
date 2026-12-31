// Device I/O only. Blood renders mono PCM. One lazy worker owns the
// optional PulseAudio (including PipeWire Pulse) client. Never connect,
// load a plugin or wait for the sound server on the editor thread.
#include <stdint.h>
#if defined(__linux__)
#include <dlfcn.h>
#include <pthread.h>
#include <string.h>

enum { BLOIDE_HZ = 24000, BLOIDE_FRAME = BLOIDE_HZ / 100 };
static pthread_mutex_t audio_lock = PTHREAD_MUTEX_INITIALIZER;
static struct {
    float cue[BLOIDE_HZ / 4], beat[BLOIDE_HZ];
    unsigned next, end, phase;
    int running, repeat;
} audio_out;

// Stable libpulse-simple ABI. No dependency on system headers or a running
// daemon to build the app, launch a window or run automated tests.
typedef struct { int format; uint32_t rate; uint8_t channels; } AudioSpec;
typedef struct { uint32_t maxlength, tlength, prebuf, minreq, fragsize; } AudioBuffer;
typedef void *AudioOpen(const char *, const char *, int, const char *, const char *,
                        const AudioSpec *, const void *, const AudioBuffer *, int *);
typedef int AudioWrite(void *, const void *, size_t, int *);
typedef void AudioFree(void *);

static void *audio_worker(void *arg) {
    (void)arg;
    // Keep the dynamic client mapped across worker lifetimes. Pulse can
    // register process-lifetime callbacks when a stream is first opened.
    static void *client;
    if (!client) client = dlopen("libpulse-simple.so.0", RTLD_LOCAL | RTLD_NOW);
    AudioOpen *open_stream = client ? (AudioOpen *)dlsym(client, "pa_simple_new") : NULL;
    AudioWrite *submit = client ? (AudioWrite *)dlsym(client, "pa_simple_write") : NULL;
    AudioFree *release = client ? (AudioFree *)dlsym(client, "pa_simple_free") : NULL;
    const AudioSpec spec = {5 /* PA_SAMPLE_FLOAT32LE */, BLOIDE_HZ, 1};
    const AudioBuffer buffer = {UINT32_MAX, 4 * BLOIDE_FRAME * sizeof(float), UINT32_MAX,
                                BLOIDE_FRAME * sizeof(float), UINT32_MAX};
    void *stream = open_stream && submit && release
        ? open_stream(NULL, "Bloide", 1 /* PA_STREAM_PLAYBACK */, NULL, "Interface",
                      &spec, NULL, &buffer, NULL) : NULL;
    unsigned idle = 0;
    while (stream) {
        float block[BLOIDE_FRAME] = {0};
        pthread_mutex_lock(&audio_lock);
        if (audio_out.repeat || audio_out.next < audio_out.end) idle = 0;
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
        if (submit(stream, block, sizeof block, NULL) < 0) break;
    }
    if (stream) release(stream);
    pthread_mutex_lock(&audio_lock);
    audio_out.running = 0;
    audio_out.next = audio_out.end;
    pthread_mutex_unlock(&audio_lock);
    return NULL;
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
    if (count && !audio_out.running) {
        pthread_t thread;
        if (!pthread_create(&thread, NULL, audio_worker, NULL)) {
            audio_out.running = 1;
            pthread_detach(thread);
        }
    }
    uint64_t queued = !count || audio_out.running;
    pthread_mutex_unlock(&audio_lock);
    return queued;
}
#else
uint64_t blood_ui_bloide_audio(uint64_t loop, const float *data, uint64_t count) {
    (void)loop; (void)data; (void)count;
    return 0;
}
#endif
