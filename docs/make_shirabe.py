# 神様のしらべ：Muse の10秒の動画から音だけ取り出し、くり返しても切れ目が出ない一節にする
# 使い方: python docs/make_shirabe.py <動画.mp4> <id>   → audio/shirabe-<id>.mp3
# 正本は docs/CONCEPT.md「神様のしらべ」。依頼文は docs/shirabe_muse_irai.md
#
# つなぎ目のなおし方: 終わりの XF 秒を、はじめの XF 秒に重ねて溶かす（等パワーのクロスフェード）。
# できる一節は (長さ − XF) 秒。くり返すと「終わり → はじめ」が、もとの曲の流れのままつながる。
# 音量は神ごとにそろえる（平均の強さ TARGET_DB、いちばん大きいところは PEAK まで）。
import subprocess, sys, os, tempfile
import numpy as np

SR = 44100
XF = 1.5            # 重ねる長さ（秒）
TARGET_DB = -15.0   # 平均の強さ（RMS, dBFS）。2026-11-16「音ちっちゃい」があったので小さくしすぎない
PEAK = 0.89         # いちばん大きいところ（約 -1dB）


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def make_loop(a):
    n = int(XF * SR)
    t = np.linspace(0, np.pi / 2, n)
    head = a[:n] * np.sin(t) + a[-n:] * np.cos(t)   # はじめ（ふえていく）＋終わり（へっていく）
    return np.concatenate([head, a[n:-n]])


def level(a):
    rms = np.sqrt(np.mean(a ** 2))
    a = a * (10 ** (TARGET_DB / 20) / max(rms, 1e-9))
    pk = np.max(np.abs(a))
    if pk > PEAK:   # 割れないように、いちばん大きいところに合わせて全体を下げる
        a = a * (PEAK / pk)
    return a


def cut(a, spec):
    # 曲の途中の無音を抜く（例: cut=6.95-8.75）。つなぎ目は 10ミリ秒で溶かして「プツッ」を出さない
    s, e = (int(float(x) * SR) for x in spec.split('-'))
    f = int(0.01 * SR)
    left, right = a[:s].copy(), a[e:].copy()
    left[-f:] *= np.linspace(1, 0, f)
    right[:f] *= np.linspace(0, 1, f)
    return np.concatenate([left, right])


def main():
    # 使い方: python docs/make_shirabe.py <動画.mp4> <id> [cut=始め-終わり] [xf=秒]
    global XF
    src, kid = sys.argv[1], sys.argv[2]
    opts = dict(o.split('=', 1) for o in sys.argv[3:])
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, '..', 'audio', 'shirabe-' + kid + '.mp3')
    a = decode(src)
    if 'xf' in opts:
        XF = float(opts['xf'])
    if 'cut' in opts and opts.get('seam') == 'cut':
        # 抜いたところを一節の頭にする（2026-11-28 雷の神）。無音のあとは新しい音がはっきり鳴りはじめるので、
        # そこから始めれば、鳴りはじめに「重ねた音」が来ない（本人「最初の始まりが詰まった感じ」）。
        # くり返しのつなぎ目＝消えていく音 → 鳴りはじめの音、で自然につながる。動画の終わり→はじめだけ XF 秒で溶かす
        s, e = (int(float(x) * SR) for x in opts['cut'].split('-'))
        f, n = int(0.01 * SR), int(XF * SR)
        left, right = a[:s].copy(), a[e:].copy()
        left[-f:] *= np.linspace(1, 0, f)
        t = np.linspace(0, np.pi / 2, n)
        a = np.concatenate([right[:-n], right[-n:] * np.cos(t) + left[:n] * np.sin(t), left[n:]])
    else:
        if 'range' in opts:
            # 鳴りはじめから、つぎの鳴りはじめの手前までを切り出す（例: range=3.17-9.57）。拍のある曲はこれがいちばん自然。
            # xf は短く（0.03〜0.05）。2026-11-28 月の神の2本目: 1.5秒重ねたら、2つの音が混ざってつなぎ目が気になった（本人）
            s, e = (int(float(x) * SR) for x in opts['range'].split('-'))
            a = a[s:e]
        if 'cut' in opts:
            a = cut(a, opts['cut'])
        a = make_loop(a)
        if 'start' in opts:
            # 一節の頭を、もとの曲の start 秒（音がはっきり鳴りはじめるところ）にまわす（2026-11-28 風・月の2本目）。
            # 一節は輪なので、まわしても切れ目は増えない。重ねた音は頭から外れ、途中にまぎれる（本人「始まりが詰まった感じ」への手当て）。
            # start は XF〜(長さ−XF) 秒のあいだで選ぶ（そこは、もとの曲そのまま）
            k = int(float(opts['start']) * SR)
            a = np.concatenate([a[k:], a[:k]])
    a = level(a)
    with tempfile.TemporaryDirectory() as td:
        raw = os.path.join(td, 'a.f32')
        a.astype(np.float32).tofile(raw)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', raw,
                        '-c:a', 'libmp3lame', '-b:a', '128k', out], check=True)
    print(kid, f'{len(a) / SR:.2f}s', out)


if __name__ == '__main__':
    main()
