from PIL import Image, ImageDraw
import sys, os
OUT = sys.argv[1]
LAR = (194, 65, 12, 255); BR = (255, 255, 255, 255); VERDE = (22, 163, 74, 255); T = (0, 0, 0, 0)
SS = 4

def botija(d, s, ox, oy, cor, furo, badge=True):
    """Desenha a botija num quadrado de 1024 'unidades', escala s, deslocamento ox/oy (em px finais*SS)."""
    P = lambda x, y: (ox + x * s, oy + y * s)
    def rr(x0, y0, x1, y1, r, fill):
        d.rounded_rectangle([P(x0, y0), P(x1, y1)], radius=r * s, fill=fill)
    # aro de protecção (com abertura)
    rr(392, 170, 632, 320, 46, cor)
    rr(448, 214, 576, 290, 22, furo)
    # válvula
    rr(484, 232, 540, 300, 10, cor)
    # corpo
    rr(316, 300, 708, 812, 150, cor)
    # base
    rr(352, 790, 672, 850, 18, cor)
    # costura
    d.rectangle([P(316, 540), P(708, 560)], fill=furo)
    # chama
    d.polygon([P(512, 588), P(568, 706), P(456, 706)], fill=furo)
    d.ellipse([P(456, 652), P(568, 764)], fill=furo)
    if badge:
        cx, cy, r = 720, 760, 128
        d.ellipse([P(cx - r - 22, cy - r - 22), P(cx + r + 22, cy + r + 22)], fill=furo if furo != T else T)
        d.ellipse([P(cx - r, cy - r), P(cx + r, cy + r)], fill=VERDE)
        d.line([P(cx - 60, cy + 4), P(cx - 14, cy + 52), P(cx + 66, cy - 44)], fill=BR, width=int(34 * s), joint='curve')

def tela(px, fundo):
    return Image.new('RGBA', (px * SS, px * SS), fundo)

def guardar(img, px, nome):
    img.resize((px, px), Image.LANCZOS).save(os.path.join(OUT, nome))

# Ícone normal: fundo laranja arredondado não (Android corta), quadrado cheio
im = tela(1024, LAR); d = ImageDraw.Draw(im)
k = 0.82; botija(d, k * SS, (1024 - 1024 * k) / 2 * SS, (1024 - 1024 * k) / 2 * SS, BR, LAR)
guardar(im, 1024, 'icon.png')
# Adaptativo: só a frente, dentro da zona segura (66%)
im = tela(1024, T); d = ImageDraw.Draw(im)
k = 0.64; botija(d, k * SS, (1024 - 1024 * k) / 2 * SS, (1024 - 1024 * k) / 2 * SS, BR, LAR)
guardar(im, 1024, 'android-icon-foreground.png')
im = tela(1024, LAR); guardar(im, 1024, 'android-icon-background.png')
# Monocromático e notificação: só silhueta branca, furos transparentes
for nome, px in [('android-icon-monochrome.png', 1024), ('notificacao.png', 96)]:
    im = tela(px, T); d = ImageDraw.Draw(im)
    k = 0.64 if px == 1024 else 0.9
    sc = px / 1024
    botija(d, k * sc * SS, (px - px * k) / 2 * SS, (px - px * k) / 2 * SS, BR, T, badge=False)
    guardar(im, px, nome)
# Ecrã de abertura: botija laranja sobre transparente (o fundo vem da configuração)
im = tela(1024, T); d = ImageDraw.Draw(im)
botija(d, 1.0 * SS, 0, 0, LAR, (255, 248, 240, 255))
guardar(im, 1024, 'splash-icon.png')
im = tela(1024, LAR); d = ImageDraw.Draw(im)
k = 0.82; botija(d, k * SS, (1024 - 1024 * k) / 2 * SS, (1024 - 1024 * k) / 2 * SS, BR, LAR)
guardar(im, 48, 'favicon.png')
