# 从思源宋体（Noto Serif SC，OFL 1.1）里只抽出标题用到的字，存成一个很小的 woff2。
# 引导、关于、分享图里的大标题改了字，就更新 TEXT 再跑一次：
#   python -m pip install fonttools brotli
#   python tools/fonts/subset_serif.py
import os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset

SRC = r'C:\Windows\Fonts\NotoSerifSC-VF.ttf'
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'fonts', 'zatan-serif.woff2')
TEXT = ''.join([
    '谱看不懂，就看手。',
    '先听它弹一遍',
    '这里告诉你按哪',
    '转到你看得清的角度',
    '换成你想学的那首',
    '关于咋弹',
    '粘贴六线谱',
    '这台设备打不开三维画面',
    '把吉他谱弹给你看',
    '？！、：',
])

font = instantiateVariableFont(TTFont(SRC), {'wght': 900})
opt = subset.Options()
opt.flavor = 'woff2'
opt.layout_features = ['kern', 'palt', 'halt']
opt.name_IDs = [0, 1, 2, 13, 14]  # 版权和许可信息跟着字体走
s = subset.Subsetter(opt)
s.populate(text=TEXT)
s.subset(font)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
font.flavor = 'woff2'
font.save(OUT)
print(len(set(TEXT)), 'chars,', os.path.getsize(OUT), 'bytes')
