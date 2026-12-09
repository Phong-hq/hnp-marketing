# Mốc từng từ của lời đọc trong video (faster-whisper, tiếng Việt) + nhịp nói theo câu.
# Dùng: <python có faster-whisper> scripts/video/vo-words.py <video.mp4> <thu-muc-ra> [--srt subtitles_vi.srt]
# Ra: words.tsv (start, end, word), phrases.tsv (cụm lời tách theo dấu câu / nghỉ ≥ 0,25 s: start, end, âm tiết, âm tiết/giây, text),
#     pace.txt (tóm tắt nhịp: âm tiết/giây từng cụm, khoảng nghỉ, cụm quá nhanh/chậm).
import sys, os, subprocess, re, json, tempfile
sys.stdout.reconfigure(encoding="utf-8")
from faster_whisper import WhisperModel
V, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
wav = os.path.join(OUT, '_vo16k.wav')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', V, '-ac', '1', '-ar', '16000', wav], check=True)
m = WhisperModel(os.environ.get('WHISPER_MODEL', 'small'), device='cpu', compute_type='int8')
segs, _ = m.transcribe(wav, language='vi', beam_size=5, word_timestamps=True, vad_filter=True)
W = [(w.start, w.end, w.word.strip()) for s in segs for w in s.words if w.word.strip()]
os.remove(wav)
with open(os.path.join(OUT, 'words.tsv'), 'w', encoding='utf-8') as f:
    f.write('start\tend\tword\n'); [f.write(f'{a:.2f}\t{b:.2f}\t{w}\n') for a, b, w in W]
# phrases: break at punctuation or a pause ≥ 0.25 s
P, cur = [], []
for i, (a, b, w) in enumerate(W):
    cur.append((a, b, w))
    gap = W[i + 1][0] - b if i + 1 < len(W) else 9
    if re.search(r'[.,?!:;]$', w) or gap >= .25:
        P.append(cur); cur = []
if cur: P.append(cur)
syl = lambda s: len(re.findall(r'[0-9A-Za-zÀ-ỹđĐ]+', s))
rows = []
for p in P:
    a, b, txt = p[0][0], p[-1][1], ' '.join(x[2] for x in p); n = sum(syl(x[2]) for x in p)
    rows.append((a, b, n, n / max(.05, b - a), txt))
with open(os.path.join(OUT, 'phrases.tsv'), 'w', encoding='utf-8') as f:
    f.write('start\tend\tam_tiet\tam_tiet_s\ttext\n'); [f.write(f'{a:.2f}\t{b:.2f}\t{n}\t{r:.1f}\t{t}\n') for a, b, n, r, t in rows]
tot = sum(r[2] for r in rows); spoken = sum(r[1] - r[0] for r in rows)
lines = [f'Tổng: {tot} âm tiết trong {spoken:.1f} s nói ({tot / max(spoken, .1):.1f} âm tiết/s). Dễ nghe cho người lướt điện thoại: 3,5–5,0 âm tiết/s.']
for i, (a, b, n, r, t) in enumerate(rows):
    flag = ' ← NHANH' if r > 5.5 else ' ← chậm' if r < 2.5 and n > 2 else ''
    gap = f'  (nghỉ trước {a - rows[i - 1][1]:.2f} s)' if i else ''
    lines.append(f'{a:6.2f}–{b:6.2f}  {r:4.1f} ât/s{flag}{gap}  {t}')
open(os.path.join(OUT, 'pace.txt'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n'); print('\n'.join(lines))
