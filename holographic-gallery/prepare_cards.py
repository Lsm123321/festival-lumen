"""Create registered card layers from local reference images."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFont

W, H = 768, 1152
LANCZOS = Image.Resampling.LANCZOS
CARDS = (
    ('winter', '圣诞树', '冬夜星树', 'WINTER EVERGREEN', '拾起冬夜的第一束光', (121, 222, 176), (8, 28, 33)),
    ('fortune', '老虎机抽奖', '幸运时刻', 'LUCKY SPIN', '灯亮的时候，好运刚刚转到', (216, 170, 255), (30, 16, 48)),
    ('birthday', '生日蛋糕', '烛光心愿', 'CANDLE WISH', '把这一岁，留给闪闪发光的梦', (255, 167, 179), (48, 21, 39)),
    ('joker', '小丑', '假面戏谑', 'THE JESTER', '帷幕掀开，笑声先登场', (255, 130, 127), (49, 18, 30)),
    ('jade-seal', '玉玺', '御印流光', 'THE JADE SEAL', '一方温玉，刻下岁月印记', (228, 213, 144), (19, 38, 31)),
)


def cutout(image, session):
    pixels = np.asarray(image.resize((320, 320), Image.Resampling.BILINEAR), dtype=np.float32) / 255
    pixels = (pixels - np.float32([.485, .456, .406])) / np.float32([.229, .224, .225])
    scores = session.run(None, {session.get_inputs()[0].name: pixels.transpose(2, 0, 1)[None]})[0][0, 0]
    scores = (scores - scores.min()) / max(float(np.ptp(scores)), 1e-6)
    mask = Image.fromarray(np.uint8(np.clip((scores - .14) / .76, 0, 1) * 255)).resize(image.size, LANCZOS)
    rgba = image.convert('RGBA')
    rgba.putalpha(mask)
    bbox = mask.point(lambda value: 255 if value > 32 else 0).getbbox()
    if bbox is None:
        raise ValueError('No subject found in reference')
    return rgba.crop(bbox), mask


def make_card(root, refs, fonts, session, index, card, reference_override=None):
    slug, filename, title, english, tagline, accent, dark = card
    dest = root / 'cards' / slug
    assets = dest / 'assets'
    assets.mkdir(parents=True, exist_ok=True)
    with Image.open(reference_override or refs / f'{filename}.png') as original:
        image = original.convert('RGB')
    subject, mask = cutout(image, session)
    subject.thumbnail((628, 704), LANCZOS)
    aligned = Image.new('RGBA', (W, H))
    aligned.paste(subject, ((W - subject.width) // 2, 194 + (704 - subject.height) // 2))
    aligned.save(assets / 'subject.png')

    # Fill the extracted subject's old position before the parallax layers drift apart.
    small = image.resize((192, 256), LANCZOS)
    hole = np.uint8(np.asarray(mask.resize(small.size)) > 27) * 255
    hole = cv2.dilate(hole, np.ones((9, 9), dtype=np.uint8))
    atmosphere = cv2.inpaint(np.asarray(small), hole, 7, cv2.INPAINT_TELEA)
    atmosphere = cv2.GaussianBlur(atmosphere, (0, 0), 4)
    atmosphere = np.asarray(Image.fromarray(atmosphere).resize((W, H), LANCZOS), dtype=np.float32)
    y, x = np.ogrid[:H, :W]
    glow = np.exp(-(((x - W / 2) / (W * .44)) ** 2 + ((y - H * .46) / (H * .37)) ** 2))
    scene = np.array(dark) + glow[..., None] * np.array(accent) * .19
    noise = np.random.default_rng(index).normal(0, 1.8, (H, W, 1))
    background = Image.fromarray(np.uint8(np.clip(scene + atmosphere * .38 + noise, 0, 255)))
    background.save(assets / 'background.png')

    silhouette = np.asarray(aligned.getchannel('A'))
    gray = np.asarray(aligned.convert('L'))
    edges = cv2.Canny(gray, 72, 150)
    edges[silhouette < 144] = 0
    contour = cv2.Canny(silhouette, 65, 145)
    outline = np.maximum(contour, edges)
    Image.fromarray(255 - outline).save(assets / 'lineart.png')

    effects = Image.new('RGBA', (W, H))
    draw = ImageDraw.Draw(effects)
    for px, py, size in ((150, 311, 11), (657, 368, 9), (615, 244, 13), (145, 759, 12), (597, 823, 10), (226, 883, 8), (112, 536, 8)):
        draw.polygon([(px, py - size), (px + 3, py - 3), (px + size, py),
                      (px + 3, py + 3), (px, py + size), (px - 3, py + 3),
                      (px - size, py), (px - 3, py - 3)], fill=(*accent, 205))
    for px, py in ((112, 420), (220, 220), (640, 613), (552, 861), (167, 818), (684, 278), (216, 740), (525, 274)):
        draw.ellipse((px - 5, py - 5, px + 5, py + 5), fill=(*accent, 150))
    effects.save(assets / 'effects.png')

    plate = Image.new('RGBA', (W, H))
    draw = ImageDraw.Draw(plate)
    pale = tuple(240 + c // 17 for c in accent)
    draw.rounded_rectangle((28, 28, W - 29, H - 29), radius=36, outline=(*accent, 155), width=3)
    draw.rounded_rectangle((42, 42, W - 43, H - 43), radius=29, outline=(*accent, 65), width=1)
    header_font = ImageFont.truetype(str(fonts / 'georgia.ttf'), 23)
    title_font = ImageFont.truetype(str(fonts / 'msyh.ttc'), 65)
    info_font = ImageFont.truetype(str(fonts / 'msyh.ttc'), 25)
    draw.text((W // 2, 93), english, anchor='mm', font=header_font, fill=(*accent, 255))
    draw.line((W // 2 - 25, 127, W // 2 + 25, 127), fill=(*accent, 175), width=2)
    draw.text((W // 2, 970), title, anchor='mm', font=title_font, fill=(*pale, 255), stroke_width=2, stroke_fill=(*dark, 255))
    draw.text((W // 2, 1047), f'NO. {index:03d}   /   典藏版', anchor='mm', font=info_font, fill=(*accent, 255))
    plate.save(assets / 'text.png')

    poster = Image.alpha_composite(background.convert('RGBA'), aligned)
    poster = Image.alpha_composite(Image.alpha_composite(poster, effects), plate)
    poster.convert('RGB').save(assets / 'preview.webp', quality=91, method=6)
    config = {'title': english, 'subtitle': title, 'edition': f'NO. {index:03d}', 'collection': '节日全息典藏',
              'description': tagline, 'appearance': {'finish': 'pearl'},
              'parameters': {'subjectScale': 1, 'subjectDepth': .42, 'backgroundDepth': -.29,
                             'effectsScale': 1, 'effectsDepth': .66, 'foil': .46}}
    (dest / 'card-config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'{slug}: bbox={mask.getbbox()}, subject={subject.size}, alpha={np.mean(silhouette > 127):.2%}', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('references', type=Path)
    parser.add_argument('--model', type=Path, default=Path.home() / '.u2net' / 'u2net.onnx')
    parser.add_argument('--cards', nargs='+', choices=[card[0] for card in CARDS], help='只生成指定卡牌')
    joker_reference = Path(__file__).resolve().parent / 'cards' / 'joker' / 'reference-20261203.png'
    parser.add_argument('--joker-reference', type=Path, default=joker_reference, help='小丑卡使用的参考图')
    args = parser.parse_args()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    session = ort.InferenceSession(str(args.model), sess_options=options, providers=['CPUExecutionProvider'])
    for index, card in enumerate(CARDS, 1):
        if args.cards and card[0] not in args.cards:
            continue
        override = args.joker_reference if card[0] == 'joker' else None
        make_card(Path(__file__).resolve().parent, args.references, Path('C:/Windows/Fonts'), session, index, card, override)


if __name__ == '__main__':
    main()
