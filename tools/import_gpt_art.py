"""
Importa a arte que o time gerou no ChatGPT (fundo verde #00FF00) para o jogo, em pixel art de verdade.

Uso:
  python3 -I tools/import_gpt_art.py <pasta: tools/art_src/gpt> <saida: src/assets/ui>

Originais em tools/art_src/gpt (prompts em docs/PASSAGEM.md):
  ui_kit.webp     painel de madeira, barra de título, placas (ferro/ouro), espaços de item (ferro/ouro)
  botoes.webp     botão normal, com o mouse por cima e pressionado
  icones_1..3     41 ícones de habilidade em grade (4×4, 4×4, 3×3)
  capa.webp       ilustração da tela inicial
  barras.webp     moldura de barra, preenchimentos (vida, mana, XP, escudo) e medalhão de nível
  icones_ui.webp  16 ícones pequenos (moeda, cadeado, pausa, play, fechar, +, −, vida, mana, escudo, XP, esquiva...)
  brasoes.webp    10 brasões de classe
  icones_menu.webp 12 ícones do menu da vila

Passos:
  1. Fundo: só sai o verde ligado à borda (preenchimento a partir da borda), para não apagar ícones verdes.
  2. Separa as peças (regiões não verdes) e recorta cada uma.
  3. Reduz para a grade do jogo: cada pixel novo é a média só dos pixels da arte (sem o fundo), com
     transparência em degrau. Assim não sobra franja verde nem borrão.
"""
import os
import sys
from collections import deque

import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]


def background(rgb):
    """Máscara do fundo: verde forte ligado à borda da imagem."""
    r, g, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
    green = (g > 170) & (r < 110) & (b < 110) & (g - np.maximum(r, b) > 110)
    h, w = green.shape
    bg = np.zeros_like(green)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if green[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if green[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and green[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    # Buracos: verde-chroma puro preso dentro da arte (meio do anel de fogo, vãos da malha, entre os dentes da
    # armadilha). Só manchas grandes (>= 30 px): as cores dos ícones verdes não chegam a esse verde puro.
    pure = (g > 225) & (r < 45) & (b < 45) & ~bg
    seen = np.zeros_like(pure)
    for y0, x0 in zip(*np.nonzero(pure)):
        if seen[y0, x0]:
            continue
        comp = [(y0, x0)]
        seen[y0, x0] = True
        i = 0
        while i < len(comp):
            y, x = comp[i]
            i += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and pure[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    comp.append((ny, nx))
        if len(comp) >= 30:
            ys, xs = zip(*comp)
            bg[list(ys), list(xs)] = True
    # Franja: pixel esverdeado encostado no fundo também sai
    fringe = (g - np.maximum(r, b) > 60) & ~bg
    near = np.zeros_like(bg)
    near[1:, :] |= bg[:-1, :]
    near[:-1, :] |= bg[1:, :]
    near[:, 1:] |= bg[:, :-1]
    near[:, :-1] |= bg[:, 1:]
    return bg | (fringe & near)


def pieces(art, min_area=400):
    """Caixas das regiões de arte (componentes ligados), maiores que min_area pixels."""
    h, w = art.shape
    seen = np.zeros_like(art)
    boxes = []
    for y0 in range(0, h, 3):
        for x0 in range(0, w, 3):
            if not art[y0, x0] or seen[y0, x0]:
                continue
            q = deque([(y0, x0)])
            seen[y0, x0] = True
            x1 = x2 = x0
            y1 = y2 = y0
            n = 0
            while q:
                y, x = q.popleft()
                n += 1
                x1, x2, y1, y2 = min(x1, x), max(x2, x), min(y1, y), max(y2, y)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and art[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            if n >= min_area:
                boxes.append((x1, y1, x2 + 1, y2 + 1))
    return boxes


def shrink(rgb, art, box, out_w, out_h):
    """Reduz a caixa para out_w×out_h: média só dos pixels de arte; transparente onde a arte cobre < 50%."""
    x1, y1, x2, y2 = box
    out = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    xs = np.linspace(x1, x2, out_w + 1)
    ys = np.linspace(y1, y2, out_h + 1)
    for j in range(out_h):
        for i in range(out_w):
            a, b = int(round(ys[j])), max(int(round(ys[j])) + 1, int(round(ys[j + 1])))
            c, d = int(round(xs[i])), max(int(round(xs[i])) + 1, int(round(xs[i + 1])))
            m = art[a:b, c:d]
            if m.mean() < 0.5:
                continue
            # Centro do bloco pesa mais (evita misturar com o pixel vizinho da grade original)
            blk = rgb[a:b, c:d][m]
            out[j, i, :3] = np.median(blk, axis=0)
            out[j, i, 3] = 255
    return Image.fromarray(out, 'RGBA')


def load(name):
    rgb = np.array(Image.open(os.path.join(SRC, name)).convert('RGB'))
    return rgb, ~background(rgb)


def scaled(rgb, art, box, pixel):
    x1, y1, x2, y2 = box
    return shrink(rgb, art, box, max(1, round((x2 - x1) / pixel)), max(1, round((y2 - y1) / pixel)))


def ui_kit():
    rgb, art = load('ui_kit.webp')
    boxes = pieces(art, 4000)
    # Ordem: painel grande (esquerda em cima), barra de título, placa de ferro, placa de ouro (direita, de cima
    # para baixo), espaço de ferro e de ouro (embaixo à esquerda)
    panel = max(boxes, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    right = sorted([b for b in boxes if b[0] > panel[2]], key=lambda b: b[1])
    slots = sorted([b for b in boxes if b[1] > panel[3] - 10 and b[2] < panel[2] + 10], key=lambda b: b[0])
    names = {'gpt_panel': panel, 'gpt_title': right[0], 'gpt_plaque': right[1], 'gpt_plaque_sel': right[2],
             'gpt_slot': slots[0], 'gpt_slot_sel': slots[1]}
    for n, b in names.items():
        scaled(rgb, art, b, 6).save(os.path.join(OUT, f'{n}.png'), optimize=True)
    return {n: scaled(rgb, art, b, 6).size for n, b in names.items()}


def buttons():
    rgb, art = load('botoes.webp')
    boxes = sorted(pieces(art, 4000), key=lambda b: b[1])
    out = {}
    for n, b in zip(('gpt_btn', 'gpt_btn_hover', 'gpt_btn_down'), boxes):
        im = scaled(rgb, art, b, 6)
        im.save(os.path.join(OUT, f'{n}.png'), optimize=True)
        out[n] = im.size
    return out


def comps(mask):
    """Caixas (y1, x1, y2, x2, pixels) dos componentes ligados de uma máscara pequena."""
    h, w = mask.shape
    seen = np.zeros_like(mask)
    out = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        y1 = y2 = y0
        x1 = x2 = x0
        n = 0
        while q:
            y, x = q.popleft()
            n += 1
            y1, y2, x1, x2 = min(y1, y), max(y2, y), min(x1, x), max(x2, x)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        out.append((y1, x1, y2 + 1, x2 + 1, n))
    return out


ICON_ORDER = {
    'icones_1.webp': (4, ['fluxo', 'automato', 'loop', 'grande_automacao', 'bloqueio', 'firewall', 'quarentena', 'bastiao',
                          'rastreio', 'rajada', 'breakpoint', 'regressao', 'martelada', 'forja', 'merge', 'golem']),
    'icones_2.webp': (4, ['raiz', 'mesh', 'tempestade_pacotes', 'espirito', 'golpe_atendimento', 'cura_remota', 'base_conhecimento',
                          'juramento_sla', 'frasco_volatil', 'consulta_lenta', 'elixir_insight', 'transmutacao',
                          'flecha_perfurante', 'chuva_flechas', 'salto_elastico', 'tempestade_nuvem']),
    'icones_3.webp': (3, ['prompt', 'visao_preditiva', 'alucinacao', 'singularidade', 'investida', 'giro_lanca', 'placa_mae',
                          'sobrecarga', 'escudo_espadas']),
}
ICON = 40


def icons():
    dest = os.path.join(OUT, 'powers')
    os.makedirs(dest, exist_ok=True)
    n = 0
    for file, (cols, ids) in ICON_ORDER.items():
        rgb, art = load(file)
        h, w = art.shape
        for k, pid in enumerate(ids):
            cx, cy = k % cols, k // cols
            cell = (int(cx * w / cols), int(cy * h / cols), int((cx + 1) * w / cols), int((cy + 1) * h / cols))
            sub = art[cell[1]:cell[3], cell[0]:cell[2]].copy()
            # Pedaços que encostam na borda da célula vazaram do ícone vizinho: fora
            parts = comps(sub)
            big = max((c[4] for c in parts), default=0)
            for (y1, x1, y2, x2, n_) in parts:
                edge = y1 == 0 or x1 == 0 or y2 == sub.shape[0] or x2 == sub.shape[1]
                if edge and n_ < big * 0.2:
                    sub[y1:y2, x1:x2] = False
            ys, xs = np.nonzero(sub)
            if not len(xs):
                continue
            box = (cell[0] + xs.min(), cell[1] + ys.min(), cell[0] + xs.max() + 1, cell[1] + ys.max() + 1)
            bw, bh = box[2] - box[0], box[3] - box[1]
            k_ = max(bw, bh) / (ICON - 2)
            mask = np.zeros_like(art)
            mask[cell[1]:cell[3], cell[0]:cell[2]] = sub
            im = shrink(rgb, mask, box, max(1, round(bw / k_)), max(1, round(bh / k_)))
            canvas = Image.new('RGBA', (ICON, ICON))
            canvas.alpha_composite(im, ((ICON - im.width) // 2, (ICON - im.height) // 2))
            canvas.save(os.path.join(dest, f'{pid}.png'), optimize=True)
            n += 1
    return n


def cover():
    im = Image.open(os.path.join(SRC, 'capa.webp')).convert('RGB')
    # Pixel da capa ≈ 6 px: guarda reduzida (nítida ao ampliar com pixelated) e leve no pacote
    small = im.resize((im.width // 3, im.height // 3), Image.BOX)
    small.save(os.path.join(OUT, 'gpt_capa.png'), optimize=True)
    return small.size


def hue(im, deg):
    """Gira a matiz (para tirar o verde do vigor a partir da barra dourada)."""
    import colorsys
    a = np.array(im).astype(float) / 255
    out = a.copy()
    for y in range(a.shape[0]):
        for x in range(a.shape[1]):
            if a[y, x, 3] == 0:
                continue
            h, l, sat = colorsys.rgb_to_hls(*a[y, x, :3])
            out[y, x, :3] = colorsys.hls_to_rgb((h + deg / 360) % 1, l, sat)
    return Image.fromarray((out * 255).astype(np.uint8), 'RGBA')


def bars():
    rgb, art = load('barras.webp')
    boxes = pieces(art, 4000)
    medal = max(boxes, key=lambda b: b[3])
    rows = sorted([b for b in boxes if b is not medal], key=lambda b: b[1])
    names = ['gpt_bar_frame', 'gpt_bar_hp', 'gpt_bar_mana', 'gpt_bar_xp', 'gpt_bar_shield']
    out = {}
    for n, b in zip(names, rows):
        im = scaled(rgb, art, b, 6)
        im.save(os.path.join(OUT, f'{n}.png'), optimize=True)
        out[n] = im.size
    hue(Image.open(os.path.join(OUT, 'gpt_bar_xp.png')).convert('RGBA'), 55).save(os.path.join(OUT, 'gpt_bar_stamina.png'), optimize=True)
    scaled(rgb, art, medal, 6).save(os.path.join(OUT, 'gpt_medal.png'), optimize=True)
    return out


def grid_icons(file, cols, rows, names, size, sub=''):
    """Ícones numa grade cols×rows (casas vazias são puladas)."""
    rgb, art = load(file)
    h, w = art.shape
    dest = os.path.join(OUT, sub) if sub else OUT
    os.makedirs(dest, exist_ok=True)
    n = 0
    for k, name in enumerate(names):
        if not name:
            continue
        cx, cy = k % cols, k // cols
        cell = (int(cx * w / cols), int(cy * h / rows), int((cx + 1) * w / cols), int((cy + 1) * h / rows))
        subm = art[cell[1]:cell[3], cell[0]:cell[2]].copy()
        parts = comps(subm)
        big = max((c[4] for c in parts), default=0)
        for (y1, x1, y2, x2, n_) in parts:
            edge = y1 == 0 or x1 == 0 or y2 == subm.shape[0] or x2 == subm.shape[1]
            if (edge and n_ < big * 0.2) or n_ < big * 0.01:
                subm[y1:y2, x1:x2] = False
        ys, xs = np.nonzero(subm)
        if not len(xs):
            continue
        box = (cell[0] + xs.min(), cell[1] + ys.min(), cell[0] + xs.max() + 1, cell[1] + ys.max() + 1)
        bw, bh = box[2] - box[0], box[3] - box[1]
        k_ = max(bw, bh) / (size - 2)
        mask = np.zeros_like(art)
        mask[cell[1]:cell[3], cell[0]:cell[2]] = subm
        im = shrink(rgb, mask, box, max(1, round(bw / k_)), max(1, round(bh / k_)))
        canvas = Image.new('RGBA', (size, size))
        canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
        canvas.save(os.path.join(dest, f'{name}.png'), optimize=True)
        n += 1
    return n


UI_ICONS = ['moeda', 'moedas', 'cadeado', 'cadeado_aberto', 'pausa', 'play', 'fechar', 'mais',
            'menos', 'vida', 'mana', 'escudo', 'xp', 'esquiva', 'lutar', 'girar']
CRESTS = ['arquimago', 'guardiao_firewall', 'cacador_bugs', 'ferreiro_codigo', 'druida_redes', 'paladino_suporte',
          'alquimista_dados', 'arqueiro_nuvem', 'oraculo_ia', 'cavaleiro_hardware', '', '']
MENU = ['inventario', 'ficha', 'missoes', 'grimorio', 'atributos', 'skills', 'loja', 'ferreiro', 'creditos', 'trocar',
        'torre', 'arena']

# Texturas dos prédios 3D: a célula inteira é a textura, que se repete na parede e no telhado.
TILES = [
    ['parede_timber', 'parede_stone', 'parede_tower'],
    ['telha_red', 'telha_blue', 'telha_purple'],
    ['telha_stone', 'porta', 'janela'],
]
TILE_PX = 32


def seam(im):
    """Quanto as bordas opostas destoam, de 0 a 255: diz se a textura repete sem emenda."""
    a = np.asarray(im.convert('RGB'), dtype=int)
    lr = np.abs(a[:, 0] - a[:, -1]).mean()
    tb = np.abs(a[0, :] - a[-1, :]).mean()
    return round(lr, 1), round(tb, 1)


def tiles():
    """Grade 3×3 de texturas: cada célula é um quadrado cheio que vira um tile de `TILE_PX`.

    Aqui não se recorta peça: a textura ocupa a célula inteira, então só se acha a parte que não é fundo e se
    reduz para o tamanho do tile. Devolve também a emenda de cada uma, para conferir antes de usar na parede.
    """
    rgb, art = load('tiquest_tiles_predios.png')
    h, w = art.shape
    dest = os.path.join(OUT, 'predios')
    os.makedirs(dest, exist_ok=True)
    out = {}
    for r, row in enumerate(TILES):
        for c, name in enumerate(row):
            x1, y1 = int(c * w / 3), int(r * h / 3)
            x2, y2 = int((c + 1) * w / 3), int((r + 1) * h / 3)
            ys, xs = np.nonzero(art[y1:y2, x1:x2])
            if not len(xs):
                continue
            box = (x1 + xs.min(), y1 + ys.min(), x1 + xs.max() + 1, y1 + ys.max() + 1)
            im = shrink(rgb, art, box, TILE_PX, TILE_PX)
            im.save(os.path.join(dest, f'{name}.png'), optimize=True)
            out[name] = seam(im)
    return out


# Objetos da vila, na ordem em que aparecem na imagem (da esquerda para a direita, de cima para baixo).
VILLAGE_PROPS = [
    ['barril', 'caixote', 'fardo_feno', 'poco', 'banco', 'barraca'],
    ['placa', 'canteiro', 'espantalho', 'cocho', 'galinheiro'],
    ['celeiro', 'moinho'],
]


def rows_of(boxes):
    """Agrupa as caixas em linhas: entra na linha corrente quem começa antes dela terminar."""
    out = []
    for b in sorted(boxes, key=lambda b: b[1]):
        if out and b[1] < max(c[3] for c in out[-1]) - (b[3] - b[1]) * 0.4:
            out[-1].append(b)
        else:
            out.append([b])
    return [sorted(r, key=lambda b: b[0]) for r in out]


def props():
    """Objetos soltos do `tiquest_vila_objetos.png`: um PNG por peça, todos na mesma escala de pixel."""
    rgb, art = load('tiquest_vila_objetos.png')
    rows = rows_of(pieces(art, 4000))
    dest = os.path.join(OUT, 'vila')
    os.makedirs(dest, exist_ok=True)
    # Escala comum: a maior peça (o celeiro) fica com 96 px de largura, e o resto acompanha.
    widest = max(b[2] - b[0] for r in rows for b in r)
    pixel = widest / 96
    n = 0
    for row, names in zip(rows, VILLAGE_PROPS):
        for box, name in zip(row, names):
            scaled(rgb, art, box, pixel).save(os.path.join(dest, f'{name}.png'), optimize=True)
            n += 1
    return n, [len(r) for r in rows]


# Bichos da fazenda: na imagem do ChatGPT são 5 blocos lado a lado (um por bicho) e 4 linhas, uma por direção.
ANIMALS = ['vaca', 'ovelha', 'porco', 'galinha', 'pato']
# Linha de origem na imagem para cada linha da folha do jogo. A folha segue a ordem dos bonecos (`ROW` em
# village3d.ts): baixo, esquerda, direita, cima. A direita vem da linha da esquerda, espelhada, porque o ChatGPT
# desenha as duas laterais viradas para o mesmo lado.
ANIMAL_ROWS = [(2, False), (1, False), (1, True), (0, False)]
CELL = 32


def animals():
    """Uma folha 3×4 por bicho, no mesmo formato das folhas dos bonecos: 3 quadros de caminhada, 4 direções.

    Os 12 quadros de um bicho são medidos juntos e ficam na mesma escala, alinhados pelo centro e pelos pés —
    medindo quadro a quadro o bicho muda de tamanho e sobe e desce de um quadro para o outro.
    """
    rgb, art = load('tiquest_animais_fazenda.png')
    h, w = art.shape
    dest = os.path.join(OUT, 'bichos')
    os.makedirs(dest, exist_ok=True)
    for i, animal in enumerate(ANIMALS):
        boxes = {}
        for out_row, (src_row, _) in enumerate(ANIMAL_ROWS):
            for f in range(3):
                cx = i * 3 + f
                x1, y1 = int(cx * w / 15), int(src_row * h / 4)
                x2, y2 = int((cx + 1) * w / 15), int((src_row + 1) * h / 4)
                ys, xs = np.nonzero(art[y1:y2, x1:x2])
                if len(xs):
                    boxes[(out_row, f)] = (x1 + xs.min(), y1 + ys.min(), x1 + xs.max() + 1, y1 + ys.max() + 1)
        if not boxes:
            continue
        # Escala comum ao bicho: o maior lado de todos os quadros cabe na célula, com 2 px de folga.
        k = max(max(b[2] - b[0], b[3] - b[1]) for b in boxes.values()) / (CELL - 2)
        sheet = Image.new('RGBA', (CELL * 3, CELL * 4))
        for (out_row, f), box in boxes.items():
            bw, bh = box[2] - box[0], box[3] - box[1]
            im = shrink(rgb, art, box, max(1, round(bw / k)), max(1, round(bh / k)))
            if ANIMAL_ROWS[out_row][1]:
                im = im.transpose(Image.FLIP_LEFT_RIGHT)
            sheet.alpha_composite(im, (f * CELL + (CELL - im.width) // 2, (out_row + 1) * CELL - im.height - 1))
        sheet.save(os.path.join(dest, f'{animal}.png'), optimize=True)
    return len(ANIMALS)


# Cenário da arena: muros, tochas, portão e estandarte, numa grade de 2 linhas.
ARENA_PIECES = [
    ['muro', 'muro_curto', 'muro_canto'],
    ['tocha_0', 'tocha_1', 'tocha_2', 'tocha_3', 'portao', 'estandarte'],
]


def arena():
    """Peças do `tiquest_arena_cenario.png`: tamanhos bem diferentes, então todas na mesma escala de pixel."""
    rgb, art = load('tiquest_arena_cenario.png')
    rows = rows_of(pieces(art, 4000))
    dest = os.path.join(OUT, 'arena')
    os.makedirs(dest, exist_ok=True)
    # Escala comum: a maior peça (o muro reto) fica com 128 px de largura, e o resto acompanha.
    widest = max(b[2] - b[0] for r in rows for b in r)
    pixel = widest / 128
    out = {}
    for row, names in zip(rows, ARENA_PIECES):
        for box, name in zip(row, names):
            im = scaled(rgb, art, box, pixel)
            im.save(os.path.join(dest, f'{name}.png'), optimize=True)
            out[name] = im.size
    return out


# Retratos: 3 por linha, na ordem dos chefes e das duas invocações com rosto próprio.
PORTRAITS = [
    ['impressora', 'autenticacao', 'bug'],
    ['latencia', 'inventario', 'api503'],
    ['esquecido', 'golem', 'espirito'],
]
PORTRAIT_PX = 48


def portraits():
    """Retratos do `tiquest_retratos.png`: um quadrado por criatura, todos do mesmo tamanho."""
    rgb, art = load('tiquest_retratos.png')
    rows = rows_of(pieces(art, 10000))
    dest = os.path.join(OUT, 'retratos')
    os.makedirs(dest, exist_ok=True)
    n = 0
    for row, names in zip(rows, PORTRAITS):
        for box, name in zip(row, names):
            shrink(rgb, art, box, PORTRAIT_PX, PORTRAIT_PX).save(os.path.join(dest, f'{name}.png'), optimize=True)
            n += 1
    return n, [len(r) for r in rows]


def ribbons():
    """As duas faixas do `tiquest_faixas.png`: vitória em cima, derrota embaixo, na mesma escala."""
    rgb, art = load('tiquest_faixas.png')
    rows = rows_of(pieces(art, 20000))
    dest = os.path.join(OUT, 'faixas')
    os.makedirs(dest, exist_ok=True)
    widest = max(b[2] - b[0] for r in rows for b in r)
    pixel = widest / 192
    out = {}
    for row, name in zip(rows, ['vitoria', 'derrota']):
        box = max(row, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
        im = scaled(rgb, art, box, pixel)
        im.save(os.path.join(dest, f'{name}.png'), optimize=True)
        out[name] = im.size
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    print('barras:', bars())
    print('ícones pequenos:', grid_icons('icones_ui.webp', 4, 4, UI_ICONS, 24, 'px'))
    print('brasões:', grid_icons('brasoes.webp', 4, 3, CRESTS, 32, 'brasoes'))
    print('menu:', grid_icons('icones_menu.webp', 4, 3, [f'icon_{n}' for n in MENU], 36))
    print('bichos:', animals())
    print('tiles (emenda esq-dir, cima-baixo):', tiles())
    print('vila:', props())
    print('arena:', arena())
    print('retratos:', portraits())
    print('faixas:', ribbons())
    if '--so-novos' in sys.argv:
        return
    print('kit:', ui_kit())
    print('botões:', buttons())
    print('ícones:', icons())
    print('capa:', cover())


main()
