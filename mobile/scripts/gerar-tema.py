"""Gera as imagens do tema (cabeçalho e fundo) em SVG: Luanda, palmeiras da Marginal,
embondeiro e um padrão inspirado nos sona (desenhos na areia dos Cokwe).
Uso: python3 gerar-tema.py <pasta>  -> cabecalho.svg e fundo.svg (converter para JPG à parte)."""
import math, os, sys

def sona(w, h, passo, cor, op_l, op_p, larg):
    out = []
    n = int((w + h) / passo) + 2
    for k in range(-n, n):
        for sinal in (1, -1):
            pts = []
            for t in range(0, int(w / (passo / 4)) + 2):
                x = t * passo / 4
                y = k * passo + sinal * x + math.sin(x / passo * math.pi * 2) * passo * 0.08
                pts.append(f"{x:.1f},{y:.1f}")
            out.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{cor}" stroke-opacity="{op_l}" stroke-width="{larg}" stroke-linecap="round"/>')
    for i in range(-1, int(w / passo) + 2):
        for j in range(-1, int(h / passo) + 2):
            out.append(f'<circle cx="{i * passo + passo / 2:.1f}" cy="{j * passo:.1f}" r="{larg * 1.6:.1f}" fill="{cor}" fill-opacity="{op_p}"/>')
    return "\n".join(out)

PREDIOS = [(0,60,120),(70,40,190),(118,70,140),(196,34,240),(238,58,170),(304,90,110),(402,46,210),(456,64,150),
           (528,38,260),(574,72,130),(654,50,180),(712,80,120),(800,44,200),(852,66,140),(926,40,230),(974,106,120)]

def cidade(base, s=1.0, x0=0):
    return "".join(f'<rect x="{x0 + x * s:.0f}" y="{base - h * s:.0f}" width="{w * s:.0f}" height="{h * s + 2:.0f}"/>' for x, w, h in PREDIOS)

def palmeira(x, base, alt, k=1.0):
    cx, cy = x + 16 * k, base - alt
    r = [f'<path d="M{x} {base} C {x + 4 * k} {base - alt * 0.45}, {x + 18 * k} {base - alt * 0.8}, {cx} {cy}" stroke-width="{9 * k}" fill="none" stroke-linecap="round"/>']
    for dx, dy in [(-78, 34), (-64, 6), (-30, -14), (30, -14), (64, 6), (78, 34)]:
        ex, ey = cx + dx * k, cy + dy * k
        qx, qy = cx + dx * 0.55 * k, cy - 30 * k + min(dy, 0) * k
        r.append(f'<path d="M{cx:.0f} {cy:.0f} Q {qx:.0f} {qy:.0f} {ex:.0f} {ey:.0f}" stroke-width="{10 * k}" fill="none" stroke-linecap="round"/>')
    return "".join(r)

def embondeiro(x, base, k=1.0):
    return f'''<g transform="translate({x} {base}) scale({k})" stroke="none">
<path d="M-58 0 C -76 -66, -20 -116, -14 -170 L 14 -170 C 20 -116, 76 -66, 58 0 Z"/>
<path d="M-10 -160 C -40 -190, -80 -200, -112 -198 L -110 -212 C -72 -214, -32 -202, 0 -176 Z"/>
<path d="M10 -160 C 40 -192, 80 -204, 116 -202 L 114 -216 C 74 -218, 34 -204, 2 -176 Z"/>
<path d="M-6 -168 L -10 -246 L 6 -246 L 8 -168 Z"/>
<ellipse cx="-114" cy="-212" rx="52" ry="20"/><ellipse cx="0" cy="-252" rx="60" ry="24"/><ellipse cx="118" cy="-216" rx="54" ry="20"/></g>'''

def cabecalho():
    W, H = 1080, 560
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs>
 <linearGradient id="c" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#8F2F0E"/><stop offset="0.55" stop-color="#C2410C"/><stop offset="1" stop-color="#E2601F"/></linearGradient>
 <radialGradient id="sol" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFC58A" stop-opacity="0.75"/><stop offset="1" stop-color="#FFC58A" stop-opacity="0"/></radialGradient>
</defs>
<rect width="{W}" height="{H}" fill="url(#c)"/>
{sona(W, H, 92, "#FFFFFF", 0.07, 0.10, 2)}
<circle cx="880" cy="520" r="200" fill="url(#sol)"/>
<circle cx="880" cy="530" r="60" fill="#FFB877" opacity="0.8"/>
<g fill="#A3380F">{cidade(548, 0.34, 560)}</g>
<path d="M0 546 C 300 540, 700 546, 1080 538 L1080 560 L0 560 Z" fill="#7C2D12"/>
<g fill="#6A240C" stroke="#6A240C">{palmeira(600, 550, 78, 0.6)}{palmeira(650, 550, 96, 0.65)}{palmeira(820, 548, 70, 0.55)}</g>
<g fill="#5A1F0A">{embondeiro(1010, 554, 0.5)}</g>
</svg>'''

def fundo():
    W, H = 1080, 2340
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4EB"/><stop offset="1" stop-color="#FFE3CC"/></linearGradient></defs>
<rect width="{W}" height="{H}" fill="url(#f)"/>
{sona(W, H, 120, "#E8925A", 0.13, 0.18, 2.4)}
<g opacity="0.2" fill="#D2692F" stroke="#D2692F">{cidade(H - 150, 0.9, 40)}{palmeira(150, H - 140, 190, 1.3)}{embondeiro(930, H - 120, 1.2)}
<path d="M0 {H - 150} C 300 {H - 170}, 760 {H - 140}, 1080 {H - 160} L1080 {H} L0 {H} Z" stroke="none"/></g>
</svg>'''

pasta = sys.argv[1]
open(os.path.join(pasta, 'cabecalho.svg'), 'w').write(cabecalho())
open(os.path.join(pasta, 'fundo.svg'), 'w').write(fundo())
