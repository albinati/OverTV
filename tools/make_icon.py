"""Gera o ícone do app (512x512) com as iniciais da família sobre o degradê da marca.
Uso: python3 tools/make_icon.py "A&B" saida.png
Chamado pelo deploy.sh quando o hesaplar.txt tem a linha "# iniciais: ...";
o resultado vai só para o pacote, nunca para o repositório."""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONTS = [
    "~/.local/share/fonts/roboto/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]
S = 512


def font(size):
    import os
    for f in FONTS:
        p = os.path.expanduser(f)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def main(text, out):
    # fundo: degradê diagonal ciano -> índigo -> violeta (o mesmo da abertura)
    stops = [(0.0, (46, 197, 255)), (0.55, (109, 124, 255)), (1.0, (168, 85, 247))]
    bg = Image.new("RGB", (S, S))
    px = bg.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * S - 2)
            for i in range(len(stops) - 1):
                if stops[i][0] <= t <= stops[i + 1][0]:
                    u = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
                    px[x, y] = lerp(stops[i][1], stops[i + 1][1], u)
                    break

    # miolo escuro arredondado, como o logo da tela
    card = Image.new("RGB", (S, S), (11, 16, 36))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((36, 36, S - 36, S - 36), radius=96, fill=255)
    img = bg.copy()
    img.paste(card, (0, 0), mask)

    # iniciais com brilho suave; o tamanho encolhe até caber no miolo
    size = 220
    while True:
        f = font(size)
        d = ImageDraw.Draw(img)
        box = d.textbbox((0, 0), text, font=f)
        w, h = box[2] - box[0], box[3] - box[1]
        if w <= S - 170 or size <= 60:
            break
        size -= 6
    pos = ((S - w) / 2 - box[0], (S - h) / 2 - box[1])
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(glow).text(pos, text, font=f, fill=(95, 225, 255, 150))
    glow = glow.filter(ImageFilter.GaussianBlur(12))
    img.paste(glow, (0, 0), glow)
    d = ImageDraw.Draw(img)
    # letras em branco; "&" e "e" de ligação em ciano, como o "TV" da marca
    x = pos[0]
    for ch in text:
        d.text((x, pos[1]), ch, font=f, fill=(95, 225, 255) if ch in "&+e" else (255, 255, 255))
        x += d.textlength(ch, font=f)
    img.save(out, "PNG")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
