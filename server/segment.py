"""Neural segmentation with U2-Net small (Apache 2.0, 4.6 MB). Runs on the CPU and loads only when first used."""
import threading
from pathlib import Path

import cv2
import numpy as np

MODEL = Path(__file__).resolve().parent / 'models' / 'u2netp.onnx'
_lock, _s = threading.Lock(), None


def saliency(img):
    """Per-pixel score from 0 to 1 of how strongly each pixel belongs to the main subject."""
    global _s
    with _lock:
        if _s is None:
            import onnxruntime as ort
            o = ort.SessionOptions()
            o.intra_op_num_threads, o.enable_cpu_mem_arena = 4, False
            _s = ort.InferenceSession(str(MODEL), o, providers=['CPUExecutionProvider'])
        x = cv2.cvtColor(cv2.resize(img, (320, 320), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB).astype(np.float32)
        x = (x / max(x.max(), 1) - (.485, .456, .406)) / (.229, .224, .225)
        y = _s.run(None, {_s.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
    y = (y - y.min()) / max(float(y.max() - y.min()), 1e-6)
    return cv2.resize(y, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC).clip(0, 1)


def matte(img):
    """Alpha for background removal: the network's shape, tightened to the photo's own edges with GrabCut."""
    s = saliency(img)
    k = min(1, 420 / max(img.shape[:2]))
    sm = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
    p = cv2.resize(s, (sm.shape[1], sm.shape[0]))
    m = np.where(p > .9, cv2.GC_FGD, np.where(p > .5, cv2.GC_PR_FGD, np.where(p > .08, cv2.GC_PR_BGD, cv2.GC_BGD))).astype(np.uint8)
    if (m == cv2.GC_FGD).sum() > 30 and (m == cv2.GC_BGD).sum() > 30:
        try:
            cv2.grabCut(sm, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 3, cv2.GC_INIT_WITH_MASK)
            g = np.isin(m, (1, 3)).astype(np.float32)
            # GrabCut may only sharpen the network's answer, never overrule it where the network is sure.
            p = np.where(p > .95, 1, np.where(p < .05, 0, .25 * p + .75 * g))
        except cv2.error:
            pass
    a = cv2.GaussianBlur(cv2.resize(p.astype(np.float32), (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC), (0, 0), max(1, .7 / k))
    return np.clip((a - .35) / .3, 0, 1)
