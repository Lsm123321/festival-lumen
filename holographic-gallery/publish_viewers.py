"""Assemble the offline Three.js detail pages from the card skill's template."""
import argparse
import json
import shutil
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('template', type=Path)
    gallery = Path(__file__).resolve().parent
    cards = sorted(path.parent.name for path in (gallery / 'cards').glob('*/card-config.json'))
    parser.add_argument('--cards', nargs='+', choices=cards, help='只更新指定卡牌的细览页')
    args = parser.parse_args()
    for slug in args.cards or cards:
        card = gallery / 'cards' / slug
        viewer = card / 'web'
        if not (viewer / 'assets' / 'card.glb').is_file():
            raise FileNotFoundError(viewer / 'assets' / 'card.glb')
        config = json.loads((card / 'card-config.json').read_text(encoding='utf-8'))
        config['assets'] = {name: f'../assets/{name}.png' for name in ('subject', 'background', 'text', 'lineart', 'effects')}
        config['assets']['model'] = './assets/card.glb'
        config['safeArea'] = {'scale': 1, 'offset': [0, 0]}
        config['appearance']['background'] = '#24212a'
        for filename in ('index.html', 'style.css', 'app.bundle.js'):
            shutil.copyfile(args.template / filename, viewer / filename)
        (viewer / 'card-config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
