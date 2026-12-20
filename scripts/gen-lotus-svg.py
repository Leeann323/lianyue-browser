# -*- coding: utf-8 -*-
"""生成莲阅「打不开」页面用的莲花插画 SVG（多个尺寸），写入 overrides/omni/。"""
import os, sys
sys.stdout.reconfigure(encoding='utf-8')
OUT = r'D:\English_Road\projects\goose-workspace\lianyue\overrides\omni'

PETAL = 'M0 0 C-62 -60 -80 -160 0 -235 C80 -160 62 -60 0 0 Z'


def svg(w, h, tag):
    s = min(w, h) / 300.0
    cx, base = w / 2.0, h * 0.96
    g = ['<g transform="translate(%0.2f %0.2f) scale(%0.4f)">' % (cx, base, s),
         '<g transform="rotate(-64)"><path transform="scale(0.58)" fill="url(#lo)" d="%s"/></g>' % PETAL,
         '<g transform="rotate(64)"><path transform="scale(0.58)" fill="url(#lo)" d="%s"/></g>' % PETAL,
         '<g transform="rotate(-34)"><path transform="scale(0.80)" fill="url(#li)" d="%s"/></g>' % PETAL,
         '<g transform="rotate(34)"><path transform="scale(0.80)" fill="url(#li)" d="%s"/></g>' % PETAL,
         '<path fill="url(#li)" d="%s"/>' % PETAL,
         '</g>']
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%g" height="%g" viewBox="0 0 %g %g">'
            '<defs>'
            '<linearGradient id="li" x1="0" y1="0" x2="0" y2="1">'
            '<stop offset="0" stop-color="#8CEBD9"/><stop offset="0.5" stop-color="#4FB3A8"/>'
            '<stop offset="1" stop-color="#2C6A93"/></linearGradient>'
            '<linearGradient id="lo" x1="0" y1="0" x2="0" y2="1">'
            '<stop offset="0" stop-color="#57BDB0" stop-opacity="0.85"/>'
            '<stop offset="1" stop-color="#2A5F8F" stop-opacity="0.85"/></linearGradient>'
            '</defs>%s</svg>\n') % (w, h, w, h, ''.join(g))


FILES = [
    ('ly-err-connection.svg', 300, 300),
    ('ly-err-server.svg', 300, 300),
    ('ly-err-url.svg', 300, 300),
    ('ly-err-session.svg', 300, 300),
    ('ly-err-crashed.svg', 300, 300),
    ('ly-err-cert-blue.svg', 221.72, 184.08),
    ('ly-welcome-back.svg', 60, 60),
    ('ly-security-error.svg', 140, 140),
    ('ly-no-connection.svg', 220, 156),
    ('ly-toolkit-err-url.svg', 300, 300),
]
for name, w, h in FILES:
    p = os.path.join(OUT, name)
    open(p, 'w', encoding='utf-8', newline='').write(svg(w, h, name))
    print('wrote', name, os.path.getsize(p), 'bytes')
