"""Gera as camadas da cena animada do Tem Gás (mesmo estilo de assets/entrada.jpg).

Coordenadas de desenho: 1080 x 1350. Desenha a 2x e reduz (bordas suaves).
Uso: python3 ferramentas/gerar-cena.py mobile/assets/cena
Saída: ceu.jpg, terra.png, mota.png, passaro.png, pino.png
"""
import math
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
W, H = 1080, 1350
S = 2  # supersampling


def hexc(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def lerp(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(len(c1)))


def gradiente_v(w, h, stops):
    """stops: [(t, cor)]"""
    im = Image.new('RGBA', (w, h))
    px = im.load()
    for y in range(h):
        t = y / (h - 1)
        for i in range(len(stops) - 1):
            if stops[i][0] <= t <= stops[i + 1][0]:
                k = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
                c = lerp(stops[i][1], stops[i + 1][1], k)
                break
        for x in range(w):
            px[x, y] = c
    return im


def P(pts):
    return [(x * S, y * S) for x, y in pts]


def B(box):
    return [v * S for v in box]


# ------------------------------------------------------------------ céu
def ceu():
    im = gradiente_v(W, H, [(0, hexc('E8743B')), (0.55, hexc('F09A5E')), (1, hexc('F4B27A'))]).convert('RGB')
    # brilho do sol
    glow = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(glow)
    cx, cy = 770, 700
    for r in range(430, 0, -6):
        g.ellipse([cx - r, cy - r, cx + r, cy + r], fill=int(150 * (1 - r / 430) ** 1.6))
    glow = glow.filter(ImageFilter.GaussianBlur(20))
    amarelo = Image.new('RGB', (W, H), (253, 226, 170))
    im = Image.composite(amarelo, im, glow)
    d = ImageDraw.Draw(im)
    d.ellipse([cx - 140, cy - 140, cx + 140, cy + 140], fill=(253, 230, 178))
    im.save(f'{OUT}/ceu.jpg', quality=88)


# ------------------------------------------------------------------ terra (prédios, colinas, estrada, embondeiro, loja)
def onda(y0, amp, fase, passo=10):
    return [(x, y0 + amp * math.sin(x / 180 + fase)) for x in range(0, W + passo, passo)]


def terra():
    im = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    predio = hexc('E79A66')
    for box in [(40, 690, 100, 800), (110, 650, 160, 800), (180, 700, 234, 800), (250, 620, 290, 800),
                (296, 680, 352, 800), (370, 720, 450, 800), (930, 690, 958, 790), (960, 640, 1000, 790),
                (1010, 700, 1080, 790)]:
        d.rectangle(B(box), fill=predio)
    # colina de trás
    d.polygon(P(onda(780, 14, 1.0) + [(W, H), (0, H)]), fill=hexc('C9683F'))
    # chão da frente com gradiente
    chao = gradiente_v(W * S, H * S, [(0, hexc('B4573A')), (0.62, hexc('AE5232')), (0.82, hexc('6E3424')),
                                      (1, hexc('242226'))])
    mask = Image.new('L', (W * S, H * S), 0)
    ImageDraw.Draw(mask).polygon(P(onda(865, 12, 2.2) + [(W, H), (0, H)]), fill=255)
    im.paste(chao, (0, 0), mask)
    d = ImageDraw.Draw(im)
    # estrada
    estrada = gradiente_v(W * S, H * S, [(0, hexc('8A5644')), (0.66, hexc('7A4C3C')), (0.8, hexc('3A3134')),
                                         (1, hexc('1C2026'))])
    m2 = Image.new('L', (W * S, H * S), 0)
    esq = [(505 - (505 - 230) * ((y - 860) / 490) ** 1.35, y) for y in range(860, H + 1, 10)]
    dir_ = [(575 + (830 - 575) * ((y - 860) / 490) ** 1.35, y) for y in range(H, 859, -10)]
    ImageDraw.Draw(m2).polygon(P(esq + dir_), fill=255)
    im.paste(estrada, (0, 0), m2)
    d = ImageDraw.Draw(im)
    # traços do meio
    for y0, y1, w in [(870, 902, 5), (932, 965, 6), (996, 1036, 7), (1186, 1220, 8), (1250, 1284, 9), (1314, 1350, 10)]:
        x0 = 540 - 25 * ((y0 - 860) / 490)
        x1 = 540 - 25 * ((y1 - 860) / 490)
        d.polygon(P([(x0 - w / 2, y0), (x0 + w / 2, y0), (x1 + w / 2, y1), (x1 - w / 2, y1)]), fill=hexc('E9CBA2'))
    # embondeiro
    tronco = hexc('5C2A18')
    d.polygon(P([(165, 715), (196, 715), (210, 760), (240, 820), (244, 885), (120, 885), (124, 820), (150, 760)]),
              fill=tronco)
    for (x0, y0, x1, y1) in [(175, 720, 130, 680), (190, 720, 250, 670), (182, 715, 180, 650)]:
        d.line(P([(x0, y0), ((x0 + x1) / 2, (y0 + y1) / 2 - 10), (x1, y1)]), fill=tronco, width=12 * S, joint='curve')
    for box in [(26, 650, 130, 694), (122, 616, 238, 668), (238, 644, 346, 688)]:
        d.ellipse(B(box), fill=tronco)
    # loja
    d.rectangle(B((770, 882, 1010, 990)), fill=hexc('F7E6CC'))
    d.rectangle(B((760, 814, 1020, 836)), fill=hexc('7A3A1E'))
    listras = 8
    for i in range(listras):
        xa = 760 + i * 260 / listras
        xb = 760 + (i + 1) * 260 / listras
        cor = hexc('E0561F') if i % 2 == 0 else hexc('FBEBD6')
        d.polygon(P([(xa, 836), (xb, 836), (xb - (6 if i == listras - 1 else 0), 882),
                     (xa + (6 if i == 0 else 0), 882)]), fill=cor)
    d.rectangle(B((808, 900, 872, 990)), fill=hexc('3B2A22'))
    d.rounded_rectangle(B((898, 904, 986, 948)), radius=8 * S, fill=hexc('1F8A4C'))
    fonte = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 26 * S)
    d.text((942 * S, 926 * S), 'GÁS', fill=(255, 255, 255, 255), font=fonte, anchor='mm')
    for x, cor in [(884, 'E0561F'), (924, '3B7BE0'), (964, 'E0561F')]:
        botija(d, x, 944, 34, 48, hexc(cor))
    im = im.resize((W, H), Image.LANCZOS)
    im.save(f'{OUT}/terra.png', optimize=True)


def botija(d, x, y, w, h, cor):
    """x,y = canto superior esquerdo do corpo (com gargalo por cima)."""
    d.rounded_rectangle(B((x + w * 0.3, y - h * 0.12, x + w * 0.7, y + h * 0.1)), radius=3 * S, fill=cor)
    d.rounded_rectangle(B((x, y + h * 0.05, x + w, y + h)), radius=int(w * 0.32) * S, fill=cor)


# ------------------------------------------------------------------ mota (virada para a direita)
def mota():
    w, h = 400, 220  # caixa: x 310..710, y 985..1205 do desenho
    ox, oy = 310, 985
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def p(pts):
        return [((x - ox) * S, (y - oy) * S) for x, y in pts]

    def b(box):
        return [(box[0] - ox) * S, (box[1] - oy) * S, (box[2] - ox) * S, (box[3] - oy) * S]

    sombra = Image.new('RGBA', im.size, (0, 0, 0, 0))
    ImageDraw.Draw(sombra).ellipse(b((330, 1160, 690, 1196)), fill=(0, 0, 0, 60))
    im = Image.alpha_composite(im, sombra.filter(ImageFilter.GaussianBlur(4 * S)))
    d = ImageDraw.Draw(im)
    escuro = hexc('1E2328')
    # garfo e guiador
    d.line(p([(396, 1150), (382, 1066)]), fill=escuro, width=8 * S)
    d.line(p([(372, 1060), (398, 1066)]), fill=escuro, width=7 * S)
    # assento e perna
    d.rounded_rectangle(b((410, 1094, 482, 1130)), radius=8 * S, fill=hexc('2F5FD0'))
    d.line(p([(456, 1100), (432, 1110), (430, 1150)]), fill=hexc('1E2A3A'), width=14 * S, joint='curve')
    # caixa de carga
    d.rounded_rectangle(b((480, 1062, 670, 1140)), radius=4 * S, fill=hexc('E7E7E7'))
    d.rectangle(b((480, 1062, 670, 1076)), fill=hexc('E0561F'))
    for x, cor in [(498, 'E0561F'), (552, '3B7BE0'), (606, 'E0561F')]:
        bx = x - ox
        by = 1010 - oy
        d.rounded_rectangle([(bx + 13) * S, (by - 4) * S, (bx + 31) * S, (by + 10) * S], radius=3 * S, fill=hexc(cor))
        d.rounded_rectangle([bx * S, (by + 6) * S, (bx + 44) * S, (by + 64) * S], radius=14 * S, fill=hexc(cor))
    # condutor
    d.polygon(p([(440, 1040), (468, 1034), (484, 1060), (482, 1104), (446, 1104), (436, 1070)]), fill=hexc('1F8A4C'))
    d.line(p([(450, 1050), (418, 1062), (390, 1062)]), fill=hexc('1F8A4C'), width=13 * S, joint='curve')
    d.ellipse(b((438, 998, 478, 1038)), fill=hexc('5A3220'))
    d.chord(b((436, 996, 480, 1030)), 180, 360, fill=hexc('F4C542'))
    # rodas
    for cx in (396, 520, 630):
        d.ellipse(b((cx - 26, 1124, cx + 26, 1176)), fill=escuro)
        d.ellipse(b((cx - 8, 1142, cx + 8, 1158)), fill=hexc('8A8F96'))
    im = im.resize((w, h), Image.LANCZOS).transpose(Image.FLIP_LEFT_RIGHT)
    im.save(f'{OUT}/mota.png', optimize=True)


def passaro():
    w, h = 70, 26
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cor = hexc('C65E35')
    d.arc([2 * S, 6 * S, 36 * S, 40 * S], 200, 330, fill=cor, width=5 * S)
    d.arc([34 * S, 6 * S, 68 * S, 40 * S], 210, 340, fill=cor, width=5 * S)
    im.resize((w, h), Image.LANCZOS).save(f'{OUT}/passaro.png', optimize=True)


def pino():
    w, h = 160, 180  # centro do círculo em (80, 72); ponta em (80, 162)
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    verde = hexc('1F8A4C')
    d.polygon([(62 * S, 110 * S), (98 * S, 110 * S), (80 * S, 162 * S)], fill=verde)
    d.ellipse([28 * S, 20 * S, 132 * S, 124 * S], fill=(255, 255, 255, 255))
    d.ellipse([36 * S, 28 * S, 124 * S, 116 * S], fill=verde)
    branco = (255, 255, 255, 255)
    d.rounded_rectangle([72 * S, 48 * S, 88 * S, 58 * S], radius=3 * S, fill=branco)
    d.rounded_rectangle([60 * S, 54 * S, 100 * S, 96 * S], radius=12 * S, fill=branco)
    d.rectangle([75 * S, 51 * S, 85 * S, 55 * S], fill=verde)
    im.resize((w, h), Image.LANCZOS).save(f'{OUT}/pino.png', optimize=True)


ceu()
terra()
mota()
passaro()
pino()
print('ok')
