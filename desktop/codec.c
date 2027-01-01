// Portable Linux package only. Wrap the pinned OpenH264 decoder, exposing
// one I420 frame at a time. Blood controls the clock, alpha and compositing.
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <wels/codec_api.h>

enum { WIDTH = 392, HEIGHT = 652, YUV = WIDTH * HEIGHT * 3 / 2 };
static ISVCDecoder *decoder;
static int draining;

static void stop(void) {
    if (decoder) {
        (*decoder)->Uninitialize(decoder);
        WelsDestroyDecoder(decoder);
        decoder = NULL;
    }
    draining = 0;
}

// A single editor has one welcome screen and one decoder. Never retain a
// pointer to Blood memory after returning to the editor.
uint64_t bloide_h264(uint64_t op, const uint8_t *src, uint64_t len, uint8_t *dst, uint64_t cap) {
    if (op < 2) {
        stop();
        if (!op) return 1;
        if (WelsCreateDecoder(&decoder) || !decoder) return 0;
        SDecodingParam p = {0};
        p.uiTargetDqLayer = 255;
        p.sVideoProperty.size = sizeof(p.sVideoProperty);
        p.sVideoProperty.eVideoBsType = VIDEO_BITSTREAM_AVC;
        if ((*decoder)->Initialize(decoder, &p)) { stop(); return 0; }
        return 1;
    }
    if (!decoder || !dst || cap != YUV) return 0;
    uint8_t *planes[3] = {0};
    SBufferInfo info = {0};
    DECODING_STATE status;
    if (op == 2 && src && len && len <= 1024 * 1024 && !draining) {
        status = (*decoder)->DecodeFrameNoDelay(decoder, src, (int)len, planes, &info);
    } else if (op == 3) {
        if (!draining) {
            draining = 1;
            (*decoder)->SetOption(decoder, DECODER_OPTION_END_OF_STREAM, &draining);
        }
        status = (*decoder)->FlushFrame(decoder, planes, &info);
    } else return 0;
    if (status != dsErrorFree && status != dsFramePending) return 0;
    if (!info.iBufferStatus) return 1;
    const SSysMEMBuffer *fmt = &info.UsrData.sSystemBuffer;
    if (fmt->iWidth != WIDTH || fmt->iHeight != HEIGHT || fmt->iFormat != videoFormatI420) return 0;
    for (unsigned p = 0; p < 3; p++) {
        int step = fmt->iStride[p != 0], w = WIDTH >> (p != 0), h = HEIGHT >> (p != 0);
        if (!planes[p] || step < w) return 0;
        for (int j = 0; j < h; j++, dst += w) memcpy(dst, planes[p] + j * step, (size_t)w);
    }
    return 2;
}
