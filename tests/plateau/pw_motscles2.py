# Essai de l'étape E2 dans le site réel : deux joueurs (1920×1080 et 1366×768) et un spectateur.
# Préparer : python3 prep_motscles2.py > /home/claude/banc/game.txt ; serveur : node server.js
import time, uuid
from playwright.sync_api import sync_playwright
G = open('/home/claude/banc/game.txt').read().strip()
A, B, S = (str(uuid.UUID(int=i)) for i in (1, 2, 3))
url = lambda me, other: f"http://localhost:8090/?as={me}&online={other}#/jouer?partie={G}"
errs = []
def shot(p, name): p.screenshot(path=f'/home/claude/banc/f{name}.png')
def card(where, name): return f'{where} [data-gc][title^="{name}"]'
def menu(p, sel, item):
    p.click(sel, button='right'); p.wait_for_selector('.pl-menu'); time.sleep(.2)
    print('  menu :', [b.inner_text() for b in p.query_selector_all('.pl-menu button')])
    p.click(f'.pl-menu [data-plm^="{item}"]'); time.sleep(.5)
def journal(p, n=3):
    return [l['body'] for l in p.evaluate("RIFT.plateau.P.st.log")][-n:]
def wait(p, cond, t=8):
    for _ in range(int(t / .25)):
        if p.evaluate(cond): return True
        time.sleep(.25)
    return False
def xp(p): return [x.inner_text() for x in p.query_selector_all('.pl-xp')]
def passe(*ps):
    for p in ps:
        wait(p, "!!document.querySelector('[data-pl=passerprio]:not([disabled])')"); p.click('[data-pl="passerprio"]'); time.sleep(1.2)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    def page(me, other, w=1920, h=1080):
        p = br.new_context(viewport={'width': w, 'height': h}).new_page()
        p.on('console', lambda m: m.type == 'error' and errs.append(f'{me[-1]}: {m.text}'))
        p.on('pageerror', lambda e: errs.append(f'{me[-1]} pageerror: {e}'))
        p.goto(url(me, other)); p.wait_for_selector('.pl-board', timeout=40000); return p
    pa = page(A, B); pb = page(B, A, 1366, 768); ps = page(S, A, 1920, 1200)
    for p in (pa, pb, ps): p.wait_for_selector('.pl-xp', timeout=15000)
    time.sleep(1)
    print('XP (A, B, spectateur) :', xp(pa), xp(pb), xp(ps))
    print('étiquettes :', [x.inner_text() for x in pa.query_selector_all('.pl-kws')])
    # 1. Hunt : Hunter Two va sur Field 1 (libre), affrontement, deux passes, conquête
    pa.drag_and_drop(card('.pl-baserow.bottom', 'Hunter Two'), '.pl-bf.n1'); time.sleep(1.5)
    passe(pa, pb)
    wait(pa, "document.querySelector('.pl-xp')?.innerText.includes('2') && [...document.querySelectorAll('.pl-xp')].some(x => x.innerText.includes('2'))")
    time.sleep(1)
    print('après conquête, XP :', xp(pa), xp(pb), xp(ps)); print('journal :', journal(pa, 2))
    # 2. XP +1 (geste)
    pa.click('.pl-xp.own'); pa.wait_for_selector('.pl-menu'); print('  menu XP :', [b.inner_text() for b in pa.query_selector_all('.pl-menu button')])
    pa.click('.pl-menu [data-plm="xp:1"]'); time.sleep(1.5)
    print('XP après +1 :', xp(pa), '| historique :', journal(pa, 1))
    shot(pa, '1-xp')
    # 3. Vision : Seer joué en base, capacité sur la chaîne
    pa.drag_and_drop(card('.pl-hand.mine', 'Seer'), '.pl-baserow.bottom .pl-base'); pa.wait_for_selector('.pl-play'); time.sleep(.3)
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '))
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    wait(pb, "!!document.querySelector('.pl-chain-it.eff')")
    print('chaîne (B) :', pb.inner_text('.pl-chain').replace('\n', ' | '))
    shot(pb, '2-vision-b')
    passe(pa, pb)
    wait(pa, "!!document.querySelector('[data-pl=vision]')")
    print('bouton A :', pa.inner_text('.pl-chain [data-pl="vision"]'), '| B :', pb.inner_text('.pl-chain .pl-tag'))
    pa.click('.pl-chain [data-pl="vision"]'); pa.wait_for_selector('.pl-peek'); time.sleep(.4)
    print('fenêtre Vision :', pa.inner_text('.pl-peek').replace('\n', ' | '))
    pa.click('[data-pl="visside"][data-v="1"]'); time.sleep(.2); shot(pa, '3-vision')
    pa.click('[data-pl="peekok"]'); time.sleep(1.5)
    print('chaîne vide ?', not pa.query_selector('.pl-chain-it'), '| journal :', journal(pa, 2))
    # 4. Repeat : Double Hit sur la chaîne, case Repeat
    pa.drag_and_drop(card('.pl-hand.mine', 'Double Hit'), '.pl-chain'); pa.wait_for_selector('.pl-play'); time.sleep(.3)
    print('case Repeat cochée ?', pa.is_checked('.pl-opt input'), '| coût :', pa.inner_text('.pl-play-cost'))
    pa.click('.pl-opt input'); time.sleep(.3)
    print('coût avec Repeat :', pa.inner_text('.pl-play-cost'), '|', pa.inner_text('.pl-play-sum'))
    shot(pa, '4-repeat')
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    wait(pb, "!!document.querySelector('.pl-chain .pl-tag.ok')")
    print('chaîne (B) :', pb.inner_text('.pl-chain').replace('\n', ' | '))
    passe(pa, pb)
    wait(pa, "!!document.querySelector('[data-pl=resoudre]')"); print('titre Résolu :', pa.get_attribute('[data-pl="resoudre"]', 'title'))
    pa.click('[data-pl="resoudre"]'); time.sleep(1.5); print('journal :', journal(pa, 1))
    # 5. Flow : Dredge Up depuis la défausse
    pa.click('.pl-baserow.bottom [data-pile="defausse"]'); pa.wait_for_selector('.pl-viewer'); time.sleep(.3)
    menu(pa, card('.pl-viewer', 'Dredge Up'), 'play:chaine')
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '), '|', pa.inner_text('.pl-play-sum'))
    shot(pa, '5-flow')
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    wait(pb, "document.querySelector('.pl-chain')?.innerText.includes('Flow')")
    print('chaîne (B) :', pb.inner_text('.pl-chain').replace('\n', ' | '))
    passe(pa, pb)
    wait(pa, "!!document.querySelector('[data-pl=resoudre]')"); pa.click('[data-pl="resoudre"]'); time.sleep(1.5)
    print('bannis (A) :', pa.inner_text('.pl-baserow.bottom [data-pile="bannissement"] .pl-pile-n'), '| défausse :', pa.inner_text('.pl-baserow.bottom [data-pile="defausse"] .pl-pile-n'), '| journal :', journal(pa, 1))
    # 6. Empower : Empowerer, sur la chaîne, puis Empowered
    menu(pa, card('.pl-baserow.bottom', 'Empowerer'), 'empower')
    print('fenêtre :', pa.inner_text('.pl-play-head').replace('\n', ' | '), '|', pa.inner_text('.pl-play-sum'))
    pa.click('[data-pl="playgo"]'); time.sleep(1.5)
    print('chaîne (A) :', pa.inner_text('.pl-chain').replace('\n', ' | '))
    passe(pa, pb)
    wait(pa, "!!document.querySelector('[data-pl=resoudre]')"); pa.click('[data-pl="resoudre"]'); time.sleep(1.5)
    wait(pb, "!!document.querySelector('.pl-flag.emp')")
    print('B voit Empowered :', [x.inner_text() for x in pb.query_selector_all('.pl-flag.emp')], '| spectateur :', [x.inner_text() for x in ps.query_selector_all('.pl-flag.emp')])
    shot(pb, '6-empowered-b')
    menu(pa, card('.pl-baserow.bottom', 'Empowerer'), 'empower'); time.sleep(.3)
    print('second Empower :', pa.inner_text('.pl-play-why')); pa.click('[data-pl="playno"]'); time.sleep(.3)
    # 7. Geste de Bob : retirer Empowered (Lacerate)
    menu(pb, card('.pl-baserow.top', 'Empowerer'), 'emp'); time.sleep(1)
    wait(pa, "!document.querySelector('.pl-flag.emp')")
    print('A voit Empowered après le geste de B :', [x.inner_text() for x in pa.query_selector_all('.pl-flag.emp')], '| journal :', journal(pa, 1))
    shot(pa, '7-fin'); shot(ps, '7-spectateur')
    print('erreurs console :', [e for e in errs if 'favicon' not in e and 'fonts.g' not in e] or 'aucune')
    br.close()
