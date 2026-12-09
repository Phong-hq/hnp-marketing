# Phát hiện nhạc nền lặp: so phổ theo nửa cung (84 dải, 55 Hz–7 kHz, đã trừ trung bình từng dải nên giọng/tông chung không lấn)
# của tiếng trong video với chính nó lệch đi L giây.
# Dùng: <python có numpy/scipy/soundfile> scripts/video/music-loop.py <video.mp4 | nhac.wav>
# Đọc kết quả (nhịp trống đã được lọc bỏ), so với trung vị:
#   ≥ +0,25 → ← LẶP: cả hoà âm và giai điệu chạy lại nguyên đoạn L giây (vd bản v3 của "Hai đường mạng": 10,0 s, 0,41) — lỗi
#   +0,15…+0,25 → (vòng hợp âm): một vòng 4 hợp âm lặp trong một đoạn — bình thường nếu các đoạn khác nhau
# Có file nhạc riêng (không giọng, vd out/music.wav) thì đưa file đó, kết quả rõ hơn.
import sys, subprocess, numpy as np, soundfile as sf, tempfile, os
from scipy.signal import stft
from scipy.ndimage import median_filter
sys.stdout.reconfigure(encoding='utf-8')
src = sys.argv[1]; SR = 22050
tmp = tempfile.mktemp(suffix='.wav')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-ac', '1', '-ar', str(SR), tmp], check=True)
x, _ = sf.read(tmp, dtype='float32'); os.remove(tmp)
f, t, Z = stft(x, SR, nperseg=4096, noverlap=4096 - 1024); hop = 1024 / SR
# chỉ giữ phần hoà âm/giai điệu (lọc trung vị theo thời gian ~0,4 s): tiếng trống lặp mỗi ô nhịp là chuyện bình thường, không tính là nhạc lặp
M = np.log1p(30 * median_filter(np.abs(Z), size=(1, int(.4 / hop) | 1)))
k = (f > 55) & (f < 7000); semi = np.round(12 * np.log2(f[k] / 55)).astype(int)
C = np.zeros((semi.max() + 1, M.shape[1]))
for i in range(C.shape[0]): C[i] = M[k][semi == i].mean(0) if (semi == i).any() else 0
C = C - C.mean(1, keepdims=True); C /= (np.linalg.norm(C, axis=0, keepdims=True) + 1e-9)
dur = len(x) / SR; res = []
for L in np.arange(1.5, min(16, dur / 2) + .01, .1):
    d = int(round(L / hop)); res.append((float((C[:, :-d] * C[:, d:]).sum(0).mean()), round(float(L), 1)))
base = float(np.median([r[0] for r in res]))
print(f'thời lượng {dur:.1f} s · tương quan trung vị {base:.2f}')
seen = []
for r, L in sorted(res, reverse=True):
    if any(abs(L - s) < .8 for s in seen): continue
    seen.append(L); print(f'lệch {L:5.1f} s  tương quan {r:.2f}' + ('  ← LẶP' if r >= base + .25 else '  (vòng hợp âm)' if r >= base + .15 else ''))
    if len(seen) >= 5: break
