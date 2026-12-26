# 음성 입력 로컬 전사 엔진(Cohere Transcribe 2). 판 백엔드(voice-engine.mjs)가 띄우는 sidecar다.
# - 들어옴(stdin): 틀 = 종류 1바이트 + 녹음 번호 uint32LE + 길이 uint32LE + 몸
#     1 open(몸 JSON {language?}) · 2 audio(16kHz 16비트 한 채널 PCM) · 3 close(남은 소리를 확정하고 done) · 4 abort(버림) · 5 load(미리 불러오기) · 6 quit
# - 나감(stdout): JSON 한 줄씩
#     {"ev":"state","phase":"loading|ready|error","model","device","ms","error"} · {"ev":"speech","s"} · {"ev":"partial","s","text"}
#     {"ev":"final","s","text","ms"} · {"ev":"done","s"} · {"ev":"error","s","type"}
# - 모델은 하나를 모든 녹음이 같이 쓰고 추론은 한 줄로 한다. 확정 글은 차례대로 다 하고, 미리보기는 녹음마다 가장 새것만 남긴다(밀리면 옛 미리보기를 건너뛴다. 소리는 버리지 않는다)
# - 모델이 아직 없어도 소리는 받아 구간을 나눠 둔다(불러오기가 끝나면 이어서 전사한다)
# - 가중치는 미리 받아 둔 HF 캐시(HF_HOME)에서 오프라인으로 읽는다. 키가 필요 없다. 소리와 글은 저장하지 않는다
import json
import os
import struct
import subprocess
import sys
import threading
import time
from collections import deque

RATE = 16000
FRAME_MS = 30
FRAME_BYTES = RATE * FRAME_MS // 1000 * 2
LEAD_FRAMES = 8          # 말 앞 여유(0.24초)
START_FRAMES = 3         # 말로 볼 연속 프레임
PREVIEW_FRAMES = 40      # 약 1.2초마다 진행 중 구간을 다시 전사
PAUSE_FRAMES = 23        # 약 0.69초 무음이면 확정(구간에 말이 MIN_FINAL_FRAMES 넘게 있을 때)
LONG_PAUSE_FRAMES = 50   # 1.5초 무음이면 짧은 구간도 확정
MIN_FINAL_FRAMES = 67    # 말 2초 미만 구간은 짧은 쉼에 확정하지 않고 다음 말과 잇는다(짧은 토막은 언어 판별이 흔들리고 토막마다 마침표가 붙는다)
MAX_FRAMES = 450         # 한 구간 상한(13.5초)
TAIL_KEEP = 6            # 확정 때 남기는 무음 꼬리
SPEECH_EVERY = 1.0       # 말이 들린다는 알림 간격(초)
MAX_NEW_TOKENS = 384     # 기본 생성 길이는 한글 문장을 자른다

MODELS = {"2b": "CohereLabs/cohere-transcribe-2.0", "nano": "CohereLabs/cohere-transcribe-2.0-nano"}

MIN_FREE_2B = 4.8 * 1024 ** 3  # 실측: 2B는 전사 중에도 4.2 GiB쯤 쓴다. 나머지는 여유

_out_lock = threading.Lock()


def emit(**msg):
    line = json.dumps(msg, ensure_ascii=False)
    with _out_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


class EnergyVad:
    # webrtcvad가 없을 때의 대신(소리 세기). 시험·예비용
    def __init__(self, threshold=500):
        self.threshold = threshold

    def is_speech(self, frame, _rate):
        n = len(frame) // 2
        if not n:
            return False
        vals = struct.unpack("<%dh" % n, frame[: n * 2])
        return (sum(v * v for v in vals) / n) ** 0.5 >= self.threshold


def make_vad():
    try:
        import webrtcvad
        return webrtcvad.Vad(2)
    except Exception:
        return EnergyVad()


class Segmenter:
    # 녹음 하나의 구간 나누기(원형과 같은 규칙). on_job(kind, seg_no, audio_bytes)
    def __init__(self, vad, on_job, on_speech):
        self.vad, self.on_job, self.on_speech = vad, on_job, on_speech
        self.buf = bytearray()
        self.lead = deque(maxlen=LEAD_FRAMES)
        self.segment = []
        self.speech_run = 0
        self.silence = 0
        self.next_preview = PREVIEW_FRAMES
        self.seg_no = 0
        self.speech_frames = 0
        self.last_speech_note = 0.0

    def feed(self, data):
        self.buf.extend(data)
        end = len(self.buf) // FRAME_BYTES * FRAME_BYTES
        for off in range(0, end, FRAME_BYTES):
            self.frame(bytes(self.buf[off:off + FRAME_BYTES]))
        del self.buf[:end]

    def frame(self, frame):
        speech = self.vad.is_speech(frame, RATE)
        if speech:
            now = time.monotonic()
            if now - self.last_speech_note >= SPEECH_EVERY:
                self.last_speech_note = now
                self.on_speech()
        if not self.segment:
            self.lead.append(frame)
            self.speech_run = self.speech_run + 1 if speech else 0
            if self.speech_run < START_FRAMES:
                return
            self.segment.extend(self.lead)
            self.lead.clear()
            self.speech_frames = START_FRAMES - 1  # 아래에서 이 프레임을 더한다
        else:
            self.segment.append(frame)
        self.silence = 0 if speech else self.silence + 1
        if speech:
            self.speech_frames += 1
        pause = self.silence >= LONG_PAUSE_FRAMES or (self.silence >= PAUSE_FRAMES and self.speech_frames >= MIN_FINAL_FRAMES)
        if pause or len(self.segment) >= MAX_FRAMES:
            trim = max(0, self.silence - TAIL_KEEP)
            self.finalize(self.segment[:len(self.segment) - trim])
        elif speech and len(self.segment) >= self.next_preview:
            self.on_job("partial", self.seg_no, b"".join(self.segment))
            self.next_preview = len(self.segment) + PREVIEW_FRAMES

    def finalize(self, frames):
        if frames:
            self.on_job("final", self.seg_no, b"".join(frames))
        self.seg_no += 1
        self.segment = []
        self.speech_run = self.silence = self.speech_frames = 0
        self.next_preview = PREVIEW_FRAMES

    def flush(self):
        # 멈춤: 모자란 프레임은 무음으로 채우고, 진행 중 구간을 확정한다
        if self.buf:
            self.frame(bytes(self.buf).ljust(FRAME_BYTES, b"\0"))
            self.buf.clear()
        if self.segment:
            self.finalize(self.segment)


def free_memory(torch):
    # 남은 GPU 메모리(바이트). Windows에서 torch.cuda.mem_get_info는 다른 프로세스가 쓰는 몫을 빼지 않는다
    # (다른 프로그램이 모델을 올려 두어도 빈 GPU와 같은 값이다). 그래서 nvidia-smi에 묻고, 못 물으면 torch의 값을 쓴다
    try:
        out = subprocess.run(
            ["nvidia-smi", "-i", f"GPU-{torch.cuda.get_device_properties(0).uuid}", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10, check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
        return int(out) * 1024 ** 2
    except (OSError, subprocess.SubprocessError, ValueError):
        return torch.cuda.mem_get_info()[0]


def auto_variant(torch, cuda):
    # 자동: GPU에 2B가 들어갈 만큼 남았으면 2B, 아니면(모르면) Nano
    try:
        return "2b" if cuda and free_memory(torch) >= MIN_FREE_2B else "nano"
    except Exception:
        return "nano"


class Transcriber:
    def __init__(self, variant, device_pref):
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
        os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
        self.torch = torch
        cuda = torch.cuda.is_available() and device_pref != "cpu"
        if variant == "auto":
            variant = auto_variant(torch, cuda)
        self.variant = variant
        self.device = "cuda" if cuda else "cpu"
        model_id = MODELS[variant]
        revision = os.environ.get("ATRIUM_VOICE_REVISION_" + variant.upper()) or None
        self.processor = AutoProcessor.from_pretrained(model_id, revision=revision, local_files_only=True)
        dtype = torch.bfloat16 if cuda else torch.float32
        kw = dict(dtype=dtype, local_files_only=True, revision=revision)
        if cuda:
            kw["device_map"] = {"": "cuda:0"}
            kw["use_kernels"] = False  # Windows: 선택 Triton 커널을 건너뛴다
        self.model = AutoModelForSpeechSeq2Seq.from_pretrained(model_id, **kw)
        if not cuda:
            torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
        try:  # 한 번 돌려 첫 추론이 늦게 부르는 라이브러리(CUDA 커널 등)를 지금 불러 둔다
            self.transcribe(b"\0\0" * (RATE // 2))
        except Exception:
            pass

    def transcribe(self, pcm, language=None):
        import numpy as np
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        inputs = self.processor.apply_transcription_request(audio, language=language, transcript_mode="verbatim")
        inputs = inputs.to(self.model.device, dtype=self.model.dtype)
        with self.torch.inference_mode():
            tokens = self.model.generate(**inputs, max_new_tokens=MAX_NEW_TOKENS)
        return self.processor.decode(tokens, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0].strip()


class FakeTranscriber:
    # 시험용(ATRIUM_VOICE_FAKE=1): 모델 없이 구간 길이를 글로 돌려준다
    def __init__(self, *_a):
        delay = float(os.environ.get("ATRIUM_VOICE_FAKE_LOAD_S", "0"))
        if delay:
            time.sleep(delay)
        self.variant, self.device = "fake", "cpu"

    def transcribe(self, pcm, language=None):
        return "seg%.1fs" % (len(pcm) / 2 / RATE)


class Engine:
    def __init__(self):
        self.variant = os.environ.get("ATRIUM_VOICE_MODEL", "auto")
        self.device_pref = os.environ.get("ATRIUM_VOICE_DEVICE", "auto")
        self.default_language = os.environ.get("ATRIUM_VOICE_LANGUAGE") or None
        if self.default_language == "auto":
            self.default_language = None
        self.fake = os.environ.get("ATRIUM_VOICE_FAKE") == "1"
        self.cv = threading.Condition()
        self.streams = {}          # s → {seg, language, cur_seg, closing}
        self.finals = deque()      # (s, seg_no, audio) | (s, None, None)=done
        self.previews = {}         # s → (seg_no, audio)
        self.model = None
        self.loading = False
        self.load_error = None
        self.quit = False
        self.vad = make_vad()
        threading.Thread(target=self.work, daemon=True).start()

    # 불러오기: 한 번만. 실패하면 다음 open·load 때 다시 한다
    def ensure_loaded(self):
        with self.cv:
            if self.model or self.loading:
                return
            self.loading, self.load_error = True, None
        threading.Thread(target=self.load, daemon=True).start()

    def load(self):
        t0 = time.monotonic()
        emit(ev="state", phase="loading")
        try:
            m = (FakeTranscriber if self.fake else Transcriber)(self.variant, self.device_pref)
        except Exception as e:  # 모델 없음·GPU 문제 등. 글은 짧게
            with self.cv:
                self.loading, self.load_error = False, type(e).__name__
                failed = [s for s in self.streams]
                self.streams.clear(); self.finals.clear(); self.previews.clear()
                self.cv.notify_all()
            emit(ev="state", phase="error", error=type(e).__name__, detail=str(e)[:300])
            for s in failed:
                emit(ev="error", s=s, type="engine_load")
            return
        with self.cv:
            self.model, self.loading = m, False
            self.cv.notify_all()
        emit(ev="state", phase="ready", model=m.variant, device=m.device, ms=int((time.monotonic() - t0) * 1000))

    def open(self, s, body):
        try:
            opt = json.loads(body.decode("utf-8")) if body else {}
        except Exception:
            opt = {}
        lang = opt.get("language") or self.default_language
        if lang == "auto":
            lang = None

        def on_job(kind, seg_no, audio, s=s):
            with self.cv:
                st = self.streams.get(s)
                if not st:
                    return
                st["cur_seg"] = seg_no + (1 if kind == "final" else 0)
                if kind == "final":
                    self.previews.pop(s, None)
                    self.finals.append((s, seg_no, audio))
                else:
                    self.previews[s] = (seg_no, audio)
                self.cv.notify_all()

        with self.cv:
            self.streams[s] = {"seg": Segmenter(self.vad, on_job, lambda s=s: emit(ev="speech", s=s)), "language": lang, "cur_seg": 0}
        self.ensure_loaded()

    def audio(self, s, data):
        st = self.streams.get(s)
        if st:
            st["seg"].feed(data)

    def close(self, s):
        st = self.streams.get(s)
        if not st:
            return
        st["seg"].flush()
        with self.cv:
            self.finals.append((s, None, None))
            self.cv.notify_all()

    def abort(self, s):
        with self.cv:
            self.streams.pop(s, None)
            self.previews.pop(s, None)
            self.finals = deque(j for j in self.finals if j[0] != s)

    def next_job(self):
        # 확정이 먼저, 미리보기는 가장 오래 기다린 녹음부터 하나
        with self.cv:
            while not self.quit:
                if self.model and self.finals:
                    return self.finals.popleft()
                if self.model and self.previews:
                    s = next(iter(self.previews))
                    seg_no, audio = self.previews.pop(s)
                    return (s, ("preview", seg_no), audio)
                self.cv.wait(0.5)
        return None

    def work(self):
        while True:
            job = self.next_job()
            if job is None:
                return
            s, seg, audio = job
            st = self.streams.get(s)
            if seg is None:  # 그 녹음 끝
                with self.cv:
                    self.streams.pop(s, None)
                emit(ev="done", s=s)
                continue
            if not st:
                continue
            t0 = time.monotonic()
            try:
                text = self.model.transcribe(audio, st["language"])
            except Exception as e:
                emit(ev="error", s=s, type="engine_infer")
                with self.cv:
                    self.streams.pop(s, None)
                    self.previews.pop(s, None)
                    self.finals = deque(j for j in self.finals if j[0] != s)
                continue
            ms = int((time.monotonic() - t0) * 1000)
            if isinstance(seg, tuple):
                # 미리보기: 그 사이 구간이 확정됐으면 버린다
                if self.streams.get(s) is st and st["cur_seg"] == seg[1]:
                    emit(ev="partial", s=s, text=text, ms=ms)
            else:
                emit(ev="final", s=s, text=text, ms=ms)

    def run(self, inp):
        head = struct.Struct("<BII")
        while True:
            h = inp.read(head.size)
            if not h or len(h) < head.size:
                break
            kind, s, n = head.unpack(h)
            body = inp.read(n) if n else b""
            if kind == 1:
                self.open(s, body)
            elif kind == 2:
                self.audio(s, body)
            elif kind == 3:
                self.close(s)
            elif kind == 4:
                self.abort(s)
            elif kind == 5:
                self.ensure_loaded()
            elif kind == 6:
                break
        with self.cv:
            self.quit = True
            self.cv.notify_all()


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    emit(ev="hello", version=1)
    engine = Engine()
    # 모델은 stdin을 읽기 전에 이 스레드에서 불러온다. Windows에서는 한 스레드가 파이프 stdin을 읽으며 막혀 있는 동안
    # 다른 스레드가 torch·numpy를 import(DLL 불러오기)하면 멈춘다(들어오는 틀이 있을 때만 조금씩 나아간다).
    # 엔진은 쓸 때만 띄우므로 뜨자마자 불러와도 된다. 그동안 들어온 틀은 파이프·Node가 쌓아 둔다
    with engine.cv:
        engine.loading = True
    engine.load()
    engine.run(sys.stdin.buffer)


if __name__ == "__main__":
    main()
