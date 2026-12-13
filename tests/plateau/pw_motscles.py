# Essai de l'étape E1 dans le site réel : deux joueurs (1920×1080 et 1366×768) et un spectateur.
# Préparer : python3 prep_motscles.py > /home/claude/banc/game.txt ; serveur : node server.js
import time, uuid
from playwright.sync_api import sync_playwright
G = open('/home/claude/banc/game.txt').read().strip()
A, B, S = (str(uuid.UUID(int=i)) for i in (1, 2, 3))
url = lambda me, other: f"http://localhost:8090/?as={me}&online={other}#/jouer?partie={G}"
errs = []
def shot(p, name): p.screenshot(path=f'/home/claude/banc/e{name}.png')
def card(where, name): return f'{where} [data-gc][title^="{name}"]'
def menu(p, sel, item):
    p.click(sel, button='right'); p.wait_for_selector('.pl-menu'); time.sleep(.2)
    print('  menu :', [b.inner_text() for b in p.query_selector_all('.pl-menu button')])
    p.click(f'.pl-menu [data-plm^="{item}"]'); time.sleep(.4)
def journal(p, n=4):
    return [l['body'] for l in p.evaluate("RIFT.plateau.P.st.log")][-n:]

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    def page(me, other, w=1920, h=1080):
        p = br.new_context(viewport={'width': w, 'height': h}).new_page()
        p.on('console', lambda m: m.type == 'error' and errs.append(f'{me[-1]}: {m.text}'))
        p.on('pageerror', lambda e: errs.append(f'{me[-1]} pageerror: {e}'))
        p.goto(url(me, other)); p.wait_for_selector('.pl-board', timeout=40000); return p
    pa = page(A, B); pb = page(B, A, 1366, 768); ps = page(S, A, 1920, 1200)
    for p in (pa, pb, ps): p.wait_for_selector('.pl-board', timeout=15000)
    pa.wait_for_selector('.pl-kws', timeout=15000); time.sleep(1)
    print('chips A :', [x.inner_text() for x in pa.query_selector_all('.pl-kws')])
    shot(pa, '1-depart')
    # 1. Accelerate : glisser Accel de la main vers la base, cocher la case
    pa.drag_and_drop(card('.pl-hand.mine', 'Accel'), '.pl-baserow.bottom .pl-base'); pa.wait_for_selector('.pl-play'); time.sleep(.3)
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '))
    print('case Accelerate cochée ?', pa.is_checked('.pl-opt input'))
    pa.click('.pl-opt input'); time.sleep(.3)
    print('coût après la case :', pa.inner_text('.pl-play-cost'), '|', pa.inner_text('.pl-play-sum'))
    shot(pa, '2-accelerate')
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    acc = pa.query_selector(card('.pl-baserow.bottom', 'Accel'))
    print('Accel en base, épuisée ?', 'ex' in acc.get_attribute('class').split())
    print('journal :', journal(pa, 1))
    # 2. Hidden : cacher Hider sur Field 1
    menu(pa, card('.pl-hand.mine', 'Hider'), 'cacher')
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '), '|', pa.inner_text('.pl-play-sum'))
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    print('drapeau :', pa.inner_text('.pl-bf .pl-flag'))
    print('B voit :', pb.query_selector_all('.pl-bf .pl-back') and 'dos de carte', '| journal B :', journal(pb, 1))
    # 3. Equip : menu de Calm Blade, clic sur Assaulter, fenêtre de paiement
    menu(pa, card('.pl-baserow.bottom', 'Calm Blade'), 'equip')
    print('bandeau :', pa.inner_text('.pl-attach'))
    pa.click(card('.pl-baserow.bottom', 'Assaulter')); pa.wait_for_selector('.pl-play'); time.sleep(.3)
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '), '|', pa.inner_text('.pl-play-sum'))
    shot(pa, '3-equip')
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    print('Puissance d\'Assaulter :', pa.inner_text(card('.pl-baserow.bottom', 'Assaulter') + ' .pl-might'))
    # 4. Ganking refusé pour Plain, puis mot-clé donné par le geste
    print('journal :', journal(pa, 2))
    # 5. Combat : Assaulter (3 + épée 2 + Assault 2) attaque Field 5 (Tanky, Plain, Backy)
    pa.evaluate("RIFT.plateau.P.st.cards.forEach(c => { if (c.owner === RIFT.plateau.P.players.find(p => p.seat === 1)?.user_id) {} })")
    pa.drag_and_drop(card('.pl-baserow.bottom', 'Assaulter'), '.pl-bf.n2'); time.sleep(1.5)
    print('état :', pa.inner_text('.pl-state'), '| Puissance en combat :', pa.inner_text('.pl-bf.n2 .pl-bf-half.bottom .pl-might'))
    pa.click('[data-pl="passerprio"]'); time.sleep(1); pb.click('[data-pl="passerprio"]'); time.sleep(1.5)
    pa.wait_for_selector('.pl-asg', timeout=8000)
    print('répartition proposée :', pa.inner_text('.pl-asg').replace('\n', ' | ')[:400])
    shot(pa, '4-repartition')
    pa.click('[data-pl="asggo"]'); time.sleep(1.5)
    print('journal :', journal(pa, 3))
    shot(pb, '5-bob')
    # 6. Geste « Mots-clés (ce tour) » sur Ganker
    menu(pa, card('.pl-baserow.bottom', 'Ganker'), 'kwd')
    pa.click('.pl-kwd [data-pl="kwstep"][data-m="tank"][data-s="1"]'); time.sleep(1.2)
    print('dialogue :', pa.inner_text('.pl-kwd').replace('\n', ' | ')[:200])
    shot(pa, '6-motscles')
    pa.click('[data-pl="kwdclose"]'); time.sleep(.5)
    print('chips Ganker :', pa.inner_text(card('.pl-baserow.bottom', 'Ganker') + ' .pl-kws'))
    print('spectateur, cartes face cachée :', len(ps.query_selector_all('.pl-bf .pl-back')), '| chips :', len(ps.query_selector_all('.pl-kws')))
    shot(ps, '7-spectateur')
    print('erreurs console :', errs or 'aucune')
    br.close()
