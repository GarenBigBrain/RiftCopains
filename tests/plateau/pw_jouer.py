# Essai de l'étape C dans le site réel : deux joueurs (1920×1080 et 1366×768) et un spectateur.
import time, uuid
from playwright.sync_api import sync_playwright
G = open('/home/claude/banc/game.txt').read().strip()
A, B, S = (str(uuid.UUID(int=i)) for i in (1, 2, 3))
url = lambda me, other: f"http://localhost:8090/?as={me}&online={other}#/jouer?partie={G}"
errs = []
def shot(p, name): p.screenshot(path=f'/home/claude/banc/c{name}.png')
def hand_card(p, name): return p.query_selector(f'.pl-hand.mine [data-gc][title^="{name}"]')

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def page(me, other, w=1920, h=1080):
        p = br.new_context(viewport={'width': w, 'height': h}).new_page()
        p.on('console', lambda m: m.type == 'error' and errs.append(f'{me[-1]}: {m.text}'))
        p.on('pageerror', lambda e: errs.append(f'{me[-1]} pageerror: {e}'))
        p.goto(url(me, other)); return p
    pa = page(A, B); pb = page(B, A, 1366, 768)
    pa.wait_for_selector('.pl-hand.mine [data-gc]', timeout=15000); pb.wait_for_selector('.pl-board', timeout=15000); time.sleep(1)
    print('main A :', [x.get_attribute('title') for x in pa.query_selector_all('.pl-hand.mine [data-gc]')])
    # 1. Unité glissée en base : fenêtre de paiement proposée
    pa.drag_and_drop('.pl-hand.mine [data-gc][title^="Unit 1"]', '.pl-baserow.bottom .pl-base')
    pa.wait_for_selector('.pl-play', timeout=4000); time.sleep(.3)
    print('fenêtre :', pa.inner_text('.pl-play').replace('\n', ' | '))
    shot(pa, '1-paiement')
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    print('base A :', [x.get_attribute('title') for x in pa.query_selector_all('.pl-baserow.bottom .pl-base [data-gc]')])
    print('runes A :', pa.inner_text('.pl-col.right .pl-runes').replace('\n', ' '))
    # 2. Unité sur un champ non contrôlé, coût non couvert : refus puis « Forcer » annulé
    pa.click('.pl-hand.mine [data-gc][title^="Unit 2"]', button='right'); time.sleep(.3)
    print('menu main :', [x.inner_text() for x in pa.query_selector_all('.pl-menu button')])
    pa.click('[data-plm^="play:champ_bataille"]'); time.sleep(.3)
    print('pourquoi :', pa.inner_text('.pl-play-why'))
    pa.click('[data-pl="playgo"]'); time.sleep(.3)
    print('refus :', pa.inner_text('.pl-force p'))
    shot(pa, '2-refus'); pa.click('[data-pl="noforce"]'); time.sleep(.2)
    pa.keyboard.press('Escape'); time.sleep(.2)
    # 3. Poser sans payer (geste) → refus
    pa.click('.pl-hand.mine [data-gc][title^="Gear One"]', button='right'); time.sleep(.3)
    pa.click('[data-plm="to:base"]'); time.sleep(.3)
    print('geste :', pa.inner_text('.pl-force p')); pa.click('[data-pl="noforce"]')
    # 4. Bob : réaction au tour d'Alice, glissée sur la chaîne, cible l'unité d'Alice
    pb.wait_for_function("document.querySelectorAll('.pl-baserow.top .pl-base [data-gc]').length > 0", timeout=8000)
    pb.drag_and_drop('.pl-hand.mine [data-gc][title^="Quick Spell"]', '.pl-chain'); pb.wait_for_selector('.pl-play', timeout=4000)
    pb.click('.pl-baserow.top .pl-base [data-gc]'); time.sleep(.3)
    print('fenêtre B :', pb.inner_text('.pl-play').replace('\n', ' | '))
    shot(pb, '3-reaction')
    pb.click('[data-pl="playgo"]'); time.sleep(1.5)
    pa.wait_for_function("document.querySelector('.pl-chain-list')", timeout=8000); time.sleep(.5)
    print('chaîne vue par A :', pa.inner_text('.pl-chain').replace('\n', ' | '), '| cible surlignée :', len(pa.query_selector_all('.pl-card.tgt')))
    shot(pa, '4-chaine-A')
    # 5. A ne peut plus jouer un sort normal ; passer refusé
    pa.drag_and_drop('.pl-hand.mine [data-gc][title^="Plain Spell"]', '.pl-chain'); time.sleep(.3)
    print('sort pendant la chaîne :', pa.inner_text('.pl-play-why')); pa.click('[data-pl="playno"]')
    pa.click('.pl-pass'); time.sleep(.2); pa.click('.pl-pass'); time.sleep(.3)
    print('passer :', pa.inner_text('.pl-force p')); pa.click('[data-pl="noforce"]')
    # 6. Bob résout
    pb.click('[data-pl="resoudre"]'); time.sleep(1.5)
    pa.wait_for_function("!document.querySelector('.pl-chain-list')", timeout=8000)
    print('chaîne après :', pa.inner_text('.pl-chain').replace('\n', ' | '), '| défausse B :', pa.inner_text('.pl-baserow.top [data-pile="defausse"] .pl-pile-n'))
    # 7. Sort normal d'Alice
    pa.drag_and_drop('.pl-hand.mine [data-gc][title^="Plain Spell"]', '.pl-chain'); pa.wait_for_selector('.pl-play'); time.sleep(.2)
    print('sort A :', pa.inner_text('.pl-play-sum')); pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    ps = page(S, f'{A},{B}', 1920, 1200); ps.wait_for_selector('.pl-chain-list', timeout=15000); time.sleep(1)
    print('spectateur chaîne :', ps.inner_text('.pl-chain').replace('\n', ' | '), '| boutons Résolu :', len(ps.query_selector_all('[data-pl="resoudre"]')))
    shot(ps, '5-spectateur')
    pa.click('[data-pl="journal"]'); time.sleep(.5)
    print(pa.inner_text('.pl-log-list'))
    shot(pa, '6-journal')
    print('erreurs console :', errs or 'aucune')
    br.close()
