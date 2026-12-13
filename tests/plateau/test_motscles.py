#!/usr/bin/env python3
"""Essais hors ligne de l'étape E1 (mots-clés de combat et de placement).
À lancer après test_combat.py (même base, migration_plateau_motscles.sql comprise)."""
import json, uuid
src = open(__file__.replace('test_motscles.py', 'test_moteur.py')).read()
exec(src.split('# ---------- Lancement')[0])

def txt(cid, t): q("update public.cards set text_en=%s where id=%s", (t, cid))
KW = lambda cid: q1("select public.partie_kw(%s)", (cid,))

# ---------- Lecture des mots-clés (lignes réelles relevées dans la base Riot le 2026-12-13) ----------
card('K1', 'Kw One', ['unit'])
cases = [
    ('<p>[Assault 2], [Shield 2] (+2 :rb_might: while I\'m an attacker or defender.)</p>', {'assault': 2, 'shield': 2}),
    ('<p>[Ganking] <em>(I can move from battlefield to battlefield.)</em></p>', {'ganking': 1}),
    ('<p>[Accelerate] (You may pay :rb_energy_1::rb_rune_fury: as an additional cost to have me enter ready.)<br />[Weaponmaster] (When you play me, you may [Equip] one of your Equipment to me for :rb_rune_rainbow: less, even if it\'s already attached.)</p>',
     {'accelerate': {'e': 1, 'p': {'fury': 1}}, 'weaponmaster': 1}),
    ('<p>[Equip] — :rb_rune_rainbow: or exhaust a friendly unit. (Pay the cost: Attach this to a unit you control.)</p>', {'equip': {'e': 0, 'p': {'any': 1}, 'alt': True}}),
    ('<p>[Equip] :rb_energy_1::rb_rune_calm: (:rb_energy_1::rb_rune_calm:: Attach this to a unit you control.)</p>', {'equip': {'e': 1, 'p': {'calm': 1}}}),
    ('<p>[Equip] :rb_energy_3::rb_rune_rainbow:. This ability\'s Energy cost is reduced by the Might of the unit you choose. (Pay the cost.)</p>', {'equip': {'e': 3, 'p': {'any': 1}, 'alt': True}}),
    ('<p>[Assault] (+1 :rb_might: while I\'m an attacker.)<br />[Deathknell][&gt;] Channel 1 rune exhausted. (When I die, get the effect.)</p>', {'assault': 1}),
    ('<p>[Empower] :rb_energy_3: (:rb_energy_3:: Empower me.)<br />[Empowered][&gt;] I have +2 :rb_might: and [Ganking]. (I can move.)</p>', {'empower': {'e': 3, 'p': {}, 'once': False}}),   # étape E2
    ('<p>Your Mechs have [Deflect] and [Ganking]. (Opponents must pay.)</p>', {}),
    ('<p>[Reaction] Kill this, :rb_exhaust:: [Add] :rb_rune_rainbow:. (Abilities that add resources can\'t be reacted to.)</p>', {}),
    ('<p>[Quick-Draw] (This has [Reaction]. When you play it, attach it to a unit you control.)<br />[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)</p>',
     {'quickdraw': 1, 'equip': {'e': 0, 'p': {'fury': 1}}}),
    ('<p>[Hidden] (Hide now for :rb_rune_rainbow: to react with later for :rb_energy_0:.)<br />[Action] (Play on your turn or in showdowns.)<br />Move a unit.</p>', {'hidden': 1, 'action': 1}),
    ('<p>[Disarm 2] (When I attack, give an enemy unit here -2 :rb_might: this turn.)</p>', {'disarm': 2}),
    ('<p>[Deflect 2] (Opponents must pay :rb_rune_rainbow::rb_rune_rainbow: to choose me.)<br />[Tank] (I must be assigned combat damage first.)</p>', {'deflect': 2, 'tank': 1}),
    ('<p>[Temporary] (If this is unattached, kill it at the start of its controller\'s Beginning Phase, before scoring.)</p>', {'temporary': 1}),
    ('<p>[Repeat] :rb_energy_1: (You may pay the additional cost to repeat this spell\'s effect.)</p>', {'repeat': [{'e': 1, 'p': {}}]}),   # étape E2
    ('<p>[Reaction][&gt;] :rb_exhaust:: [Add] :rb_energy_1:. (Abilities that add resources can\'t be reacted to.)</p>', {}),
    ('<p>[Legion] — When you play me, ready me. (Get the effect.)</p>', {}),
]
for t, exp in cases:
    txt('K1', t); got = KW('K1')
    check(got == exp, f'lecture : {t[3:45]}… → {exp}' + ('' if got == exp else f' (lu {got})'))

# ---------- Cartes d'essai ----------
def unit(cid, name, m, t='', e=0, p=0, doms=('fury',)):
    card(cid, name, ['unit'], list(doms)); q("update public.cards set might=%s, energy=%s, power=%s, text_en=%s where id=%s", (m, e, p, t, cid))
def gear(cid, name, t='', e=0, p=0, doms=('fury',), bonus=None):
    card(cid, name, ['gear'], list(doms)); q("update public.cards set energy=%s, power=%s, text_en=%s where id=%s", (e, p, t, cid))
    if bonus: q("update public.cards set source=%s where id=%s", (json.dumps({'riot': {'mightBonus': {'value': bonus}}}), cid))
def spell(cid, name, t='', e=0, p=0, doms=('fury',)):
    card(cid, name, ['spell'], list(doms)); q("update public.cards set energy=%s, power=%s, text_en=%s where id=%s", (e, p, t, cid))
unit('XA', 'Assaulter', 3, '<p>[Assault 2] (+2.)</p>')
unit('XS', 'Shielder', 2, '<p>[Shield] (+1.)</p>')
unit('XT', 'Tanky', 2, '<p>[Tank] (First.)</p>')
unit('XB', 'Backy', 2, '<p>[Backline] (Last.)</p>')
unit('XN', 'Plain', 2)
unit('XG', 'Ganker', 1, '<p>[Ganking] (Move.)</p>')
unit('XD', 'Disarmer', 2, '<p>[Disarm] (When I attack.)</p>')
unit('XC', 'Accel', 2, '<p>[Accelerate] (You may pay :rb_energy_1::rb_rune_fury: as an additional cost to have me enter ready.)</p>', e=1)
unit('XW', 'Weaponmaster', 2, '<p>[Weaponmaster] (When you play me.)</p>', e=1)
unit('XM', 'Ambusher', 2, '<p>[Ambush] (You may play me as a [Reaction] to a battlefield where you have units.)</p>', e=1)
unit('XF', 'Deflector', 2, '<p>[Deflect 2] (Opponents must pay.)</p>')
unit('XH', 'Hider', 3, '<p>[Hidden] (Hide now for :rb_rune_rainbow: to react with later for :rb_energy_0:.)</p>', e=4, p=1)
unit('XP', 'Temp', 1, '<p>[Temporary] (Kill me.)</p>')
gear('WE', 'Calm Blade', '<p>[Equip] :rb_energy_1::rb_rune_fury: (Attach.)</p>', e=1, bonus=2)
gear('WR', 'Rainbow Blade', '<p>[Equip] :rb_rune_rainbow: (Attach.)</p>', e=1, bonus=1)
gear('WQ', 'Quick Sword', '<p>[Quick-Draw] (This has [Reaction].)<br />[Equip] :rb_rune_fury: (Attach.)</p>', e=1, bonus=1)
gear('WD', 'Deploy Tower', '<p>[Deploy] (Play this only to a battlefield. When an opponent holds here, kill this.)</p>', e=1)
spell('SZ', 'Zap', '<p>[Reaction] (Play any time.)<br />Deal 2.</p>')
spell('SH', 'Hidden Zap', '<p>[Hidden] (Hide now.)<br />Deal 1 to a unit here.</p>', e=3)
spell('SN', 'Normal Spell', '')

g, e = call(A, 'partie_creer', p_adversaire=str(B))
call(B, 'partie_repondre', p_game=g, p_accepte=True)
call(A, 'partie_choisir_deck', p_game=g, p_deck=dA, p_champ='B1')
call(B, 'partie_choisir_deck', p_game=g, p_deck=dB, p_champ='B5')
q("update games set first_player=%s, turn_player=%s where id=%s", (str(A), str(A), g))
call(A, 'partie_mulligan', p_game=g, p_cartes=[]); call(B, 'partie_mulligan', p_game=g, p_cartes=[])
def put(u, cid, zone='base', bf=None, exhausted=False, down=False):
    return q1("insert into game_cards (game_id, owner_id, card_id, zone, bf_id, exhausted, position, face_down) values (%s,%s,%s,%s,%s,%s,100,%s) returning id",
              (g, str(u), cid, zone, bf, exhausted, down))
G = lambda col: q1(f"select {col} from games where id=%s", (g,))
C = lambda i, col: q1(f"select {col} from game_cards where id=%s", (i,))
PW = lambda i: q1("select public.partie_puissance(%s)", (i,))
log = lambda: [l['body'] for l in etat(A, g)['log']]
fresh = lambda: q("update game_cards set exhausted=false where game_id=%s", (g,))
def reset(u=A, turn=3):
    q("update games set turn_player=%s, turn_number=%s, phase='action', sd_bf=null, sd_combat=false, sd_step=null, focus=null, priority=null, passes=0, resolving=null, attacker=null, defender=null, assign='{}', disarm='[]' where id=%s", (str(u), turn, g))
    q("update game_cards set contested_by=null where game_id=%s", (g,))
    q("update game_players set pool_energy=0, pool_power='{}' where game_id=%s", (g,))
def clear_bf(bf):
    q("update game_cards set zone='defausse', bf_id=null, attached_to=null where game_id=%s and zone='champ_bataille' and bf_id=%s", (g, bf))
def runes(u, dom='fury', n=4, ex=False):
    q("update game_cards set zone='deck_runes' where game_id=%s and owner_id=%s and zone='runes'", (g, str(u)))
    rid = 'RF' if dom == 'fury' else 'RC'
    return [put(u, rid, 'runes', exhausted=ex) for _ in range(n)]
b1 = q1("select id from game_cards where game_id=%s and card_id='B1' and zone='champ_bataille'", (g,))
b5 = q1("select id from game_cards where game_id=%s and card_id='B5' and zone='champ_bataille'", (g,))
reset()

# ---------- État : mots-clés lisibles ----------
xa = put(A, 'XA')
st = etat(B, g); x = [c for c in st['cards'] if c['id'] == xa][0]
check(x['kw'] == {'assault': 2}, 'état : mots-clés d\'une unité en jeu lisibles par l\'adversaire')

# ---------- Assault / Shield (807, 814) ----------
xs = put(B, 'XS', 'champ_bataille', b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
check(PW(xa) == 3 and PW(xs) == 2, 'hors combat : Puissance imprimée')
r, e = call(A, 'partie_bouger', p_game=g, p_cartes=[xa], p_zone='champ_bataille', p_bf=b5)
check(not e and G('sd_combat') and G('attacker') == str(A), 'combat : Assaulter attaque')
check(PW(xa) == 5 and PW(xs) == 3, 'combat : Assault 2 (3 → 5), Shield 1 (2 → 3)')
st = etat(A, g); check([c for c in st['cards'] if c['id'] == xa][0]['pw'] == 5, 'état : Puissance avec Assault')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
check(C(xs, 'zone') == 'defausse' and C(xa, 'zone') == 'champ_bataille' and C(b5, 'controller') == str(A), 'combat : 5 contre 3, Alice gagne et conquiert')
check(PW(xa) == 3, 'après le combat : Assault ne compte plus')

# ---------- Tank / Backline (815, 826) ----------
reset(); fresh(); clear_bf(b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
xt, xn, xb = put(B, 'XT', 'champ_bataille', b5), put(B, 'XN', 'champ_bataille', b5), put(B, 'XB', 'champ_bataille', b5)
a1 = put(A, 'XN'); q("update public.cards set might=4 where id='XN'")
r, e = call(A, 'partie_bouger', p_game=g, p_cartes=[a1], p_zone='champ_bataille', p_bf=b5)
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
check(G('sd_step') == 'attribution', 'étape des dégâts (4 contre trois unités de 4 ; Puissance de Plain passée à 4)')
camp = q("select id, rang from public.partie_camp(%s, %s, %s)", (g, b5, str(B)))
check(dict(camp) == {xt: 0, xn: 1, xb: 2}, 'rangs : Tank 0, sans 1, Backline 2')
r, e = call(A, 'partie_attribuer', p_game=g, p_rep=json.dumps({str(xn): 4})); check(e and '[Tank]' in e, 'Tank : dégâts sur une autre unité d\'abord refusés')
r, e = call(A, 'partie_attribuer', p_game=g, p_rep=json.dumps({str(xt): 2, str(xb): 2})); check(e and '[Backline]' in e, 'Backline : touchée avant l\'unité sans mot-clé, refusé')
r, e = call(A, 'partie_attribuer', p_game=g, p_rep=json.dumps({str(xt): 2, str(xn): 2})); check(not e, 'Tank puis unité sans mot-clé : accepté')
q("update public.cards set might=2 where id='XN'")
reset(); clear_bf(b5); q("update game_cards set zone='defausse', bf_id=null where game_id=%s and zone in ('base','champ_bataille') and bf_id is not distinct from null and owner_id is not null and card_id not like 'B%%'", (g,))

# ---------- Ganking (810) et geste « Mots-clés (ce tour) » ----------
fresh(); clear_bf(b1)
xg, xn2 = put(A, 'XG', 'champ_bataille', b1), put(A, 'XN', 'champ_bataille', b1)
q("update game_cards set controller=%s where id=%s", (str(A), b1)); q("update game_cards set controller=null where id=%s", (b5,))
r, e = call(A, 'partie_bouger', p_game=g, p_cartes=[xg, xn2], p_zone='champ_bataille', p_bf=b5)
check(e and '[Ganking]' in e and 'Plain' in e and 'Ganker' not in e.split(':')[-1], 'champ → champ : l\'unité sans Ganking est nommée, refus')
r, e = call(B, 'partie_motcle', p_game=g, p_card=xn2, p_mot='ganking', p_delta=1); check(not e and q1("select public.partie_kwn(%s,'ganking')", (xn2,)) == 1, 'geste : Ganking donné ce tour (même sur une unité adverse)')
r, e = call(A, 'partie_bouger', p_game=g, p_cartes=[xg, xn2], p_zone='champ_bataille', p_bf=b5)
check(not e and C(xg, 'bf_id') == b5 and C(xn2, 'bf_id') == b5, 'les deux unités passent de Field 1 à Field 5')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_motcle', p_game=g, p_card=xg, p_mot='tank', p_delta=-1); check(e and 'pas ce mot-clé' in e, 'retirer un mot-clé absent : refus')
call(A, 'partie_passer_tour', p_game=g)
check(C(xn2, 'kw_mod') == {} and q1("select public.partie_kwn(%s,'ganking')", (xn2,)) == 0, 'fin du tour : mots-clés donnés retirés')
check(any('mots-clés du tour retirés' in b for b in log()), 'journal : fin du tour')

# ---------- Disarm (831) ----------
reset(); fresh(); clear_bf(b1); clear_bf(b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
xd = put(A, 'XD'); d1 = put(B, 'XN', 'champ_bataille', b5)
call(A, 'partie_bouger', p_game=g, p_cartes=[xd], p_zone='champ_bataille', p_bf=b5)
check(C(d1, 'might_mod') == -1 and G('disarm') == [], 'Disarm : une seule unité en face, −1 automatique')
check(any('Disarm 1 de Disarmer : Plain (Bob) −1' in b for b in log()), 'journal : Disarm')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
reset(); fresh(); clear_bf(b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
q("update game_cards set zone='base', bf_id=null, might_mod=0, damage=0 where id=%s", (xd,))
d1, d2 = put(B, 'XN', 'champ_bataille', b5), put(B, 'XT', 'champ_bataille', b5)
call(A, 'partie_bouger', p_game=g, p_cartes=[xd], p_zone='champ_bataille', p_bf=b5)
check(G('disarm') == [{'src': xd, 'x': 1}], 'Disarm : deux unités en face, choix en attente')
r, e = call(A, 'partie_passer', p_game=g); check(e and 'Disarm' in e, 'l\'attaquant passe sans choisir : refus')
r, e = call(B, 'partie_desarmer', p_game=g, p_src=xd, p_cible=d1); check(e and 'attaquant' in e, 'le défenseur ne choisit pas')
r, e = call(A, 'partie_desarmer', p_game=g, p_src=xd, p_cible=xd); check(e and '831' in e, 'cible alliée refusée')
r, e = call(A, 'partie_desarmer', p_game=g, p_src=xd, p_cible=d2); check(not e and C(d2, 'might_mod') == -1 and G('disarm') == [], 'Alice choisit Tanky : −1')
r, e = call(A, 'partie_passer', p_game=g); check(not e, 'puis passe')
call(B, 'partie_passer', p_game=g)
reset(); clear_bf(b5)

# ---------- Accelerate (805) ----------
fresh(); rr = runes(A, 'fury', 4)
xc = put(A, 'XC', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xc, p_zone='base', p_epuiser=rr[:2], p_recycler=rr[:1], p_opts=json.dumps({'accelerate': True}))
check(not e and not C(xc, 'exhausted'), 'Accelerate payé (1 + 1 énergie, 1 Fureur) : l\'unité entre prête')
check(any('Accel en base' in b and 'Accelerate (entre prête)' in b for b in log()), 'journal : Accelerate')
xc2 = put(A, 'XC', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xc2, p_zone='base', p_epuiser=rr[2:3]); check(not e and C(xc2, 'exhausted'), 'sans l\'option : entre épuisée')
xc3 = put(A, 'XC', 'main'); rr = runes(A, 'chaos', 3)
r, e = call(A, 'partie_jouer', p_game=g, p_card=xc3, p_zone='base', p_epuiser=rr[:2], p_recycler=rr[:1], p_opts=json.dumps({'accelerate': True}))
check(e and '1 puissance Fureur' in e, 'Accelerate : la puissance Chaos ne paie pas le coût Fureur')
xn3 = put(A, 'XN', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xn3, p_zone='base', p_opts=json.dumps({'accelerate': True})); check(e and 'Accelerate' in e, 'option sans le mot-clé : refus')

# ---------- Weaponmaster (821) et Equip (818) ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
we = put(A, 'WE'); wr = put(A, 'WR')
xw = put(A, 'XW', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xw, p_zone='base', p_epuiser=rr[:2], p_opts=json.dumps({'arme': we}))
check(e and 'Fureur' in e, 'Weaponmaster avec Calm Blade : 1 énergie + 1 Fureur en plus, non payés : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xw, p_zone='base', p_epuiser=rr[:2], p_recycler=rr[:1], p_opts=json.dumps({'arme': we}))
check(not e and C(we, 'attached_to') == xw and PW(xw) == 4, 'Weaponmaster : Calm Blade attachée (Puissance 2 + 2)')
xw2 = put(A, 'XW', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xw2, p_zone='base', p_epuiser=rr[2:3], p_opts=json.dumps({'arme': wr}))
check(not e and C(wr, 'attached_to') == xw2, 'Weaponmaster : Equip « toute couleur » réduit à 0, seule l\'énergie de l\'unité')
r, e = call(A, 'partie_jouer', p_game=g, p_card=put(A, 'XN', 'main'), p_zone='base', p_opts=json.dumps({'arme': wr})); check(e and 'Weaponmaster' in e, 'arme sans le mot-clé : refus')
r, e = call(A, 'partie_equiper', p_game=g, p_card=wr, p_hote=xw); check(e and 'toute couleur' in e, 'Equip sans payer : refus')
r, e = call(A, 'partie_equiper', p_game=g, p_card=wr, p_hote=xw, p_recycler=rr[3:4])
check(not e and C(wr, 'attached_to') == xw and PW(xw) == 5, 'Equip payé : Rainbow Blade passe sur le premier Weaponmaster')
r, e = call(A, 'partie_equiper', p_game=g, p_card=xn3, p_hote=xw); check(e and '[Equip]' in e, 'Equip sur une carte sans le mot-clé : refus')

# ---------- Quick-Draw (819) : équipement joué en réaction et attaché ----------
reset(B); fresh(); rr = runes(A, 'fury', 4)
sn = put(B, 'SN', 'main')
call(B, 'partie_jouer', p_game=g, p_card=sn, p_zone='chaine')
call(B, 'partie_passer', p_game=g)
check(G('priority') == str(A), 'chaîne : Alice a la priorité')
wq = put(A, 'WQ', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=wq, p_zone='base', p_epuiser=rr[:1], p_recycler=rr[:1])
check(e and 'Quick-Draw' in e, 'Quick-Draw sans unité choisie : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=wq, p_zone='base', p_epuiser=rr[:1], p_recycler=rr[:1], p_opts=json.dumps({'hote': xc}))
check(not e and C(wq, 'attached_to') == xc, 'Quick-Draw : joué en réaction, attaché à Accel')
r, e = call(A, 'partie_jouer', p_game=g, p_card=put(A, 'G1', 'main'), p_zone='base', p_epuiser=rr[1:2]); check(e and 'seules les cartes [Reaction]' in e, 'équipement sans Quick-Draw pendant la chaîne : refus')
q("update game_cards set zone='defausse' where game_id=%s and zone='chaine'", (g,)); reset()

# ---------- Deploy (830) ----------
fresh(); rr = runes(A, 'fury', 4); clear_bf(b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
bob5 = put(B, 'XN', 'champ_bataille', b5)
wd = put(A, 'WD', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=wd, p_zone='base', p_epuiser=rr[:1]); check(e and '[Deploy]' in e, 'Deploy en base : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=wd, p_zone='champ_bataille', p_bf=b5, p_epuiser=rr[:1])
check(not e and C(wd, 'zone') == 'champ_bataille' and C(wd, 'bf_id') == b5, 'Deploy joué sur Field 5 (contrôlé par Bob)')
g1 = put(A, 'G1', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=g1, p_zone='champ_bataille', p_bf=b5, p_epuiser=rr[1:3]); check(e and 'sauf [Deploy]' in e, 'équipement ordinaire sur un champ : refus')
call(A, 'partie_passer_tour', p_game=g)
check(C(wd, 'zone') == 'defausse' and any('[Deploy] : Bob tient ce champ' in b for b in log()), 'Bob tient Field 5 : Deploy Tower détruite')

# ---------- Deflect (809) ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
xf = put(B, 'XF', 'base')
sz = put(A, 'SZ', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=sz, p_zone='chaine', p_cibles=[xf]); check(e and '2 puissance toute couleur' in e, 'cible avec Deflect 2 : 2 puissance en plus exigées')
r, e = call(A, 'partie_jouer', p_game=g, p_card=sz, p_zone='chaine', p_cibles=[xf], p_recycler=rr[:2])
check(not e and any('Deflect +2' in b for b in log()), 'Deflect payé (2 runes recyclées), noté au journal')
q("update game_cards set zone='defausse' where game_id=%s and zone='chaine'", (g,)); reset()
xf2 = put(A, 'XF', 'base'); sz2 = put(A, 'SZ', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=sz2, p_zone='chaine', p_cibles=[xf2]); check(not e, 'sa propre unité avec Deflect : pas de coût en plus')
q("update game_cards set zone='defausse' where game_id=%s and zone='chaine'", (g,)); reset()

# ---------- Ambush (822) ----------
fresh(); rr = runes(A, 'fury', 4); clear_bf(b5); q("update game_cards set controller=%s where id=%s", (str(B), b5))
d5 = put(B, 'XN', 'champ_bataille', b5)
xm = put(A, 'XM', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xm, p_zone='champ_bataille', p_bf=b5, p_epuiser=rr[:1]); check(e and '[Ambush]' in e, 'Ambush sans unité sur le champ : refus')
an = put(A, 'XN'); call(A, 'partie_bouger', p_game=g, p_cartes=[an], p_zone='champ_bataille', p_bf=b5)
check(G('sd_combat'), 'combat sur Field 5')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xm, p_zone='champ_bataille', p_bf=b5, p_epuiser=rr[:1])
check(not e and C(xm, 'bf_id') == b5 and G('focus') == str(B), 'Ambush : unité jouée pendant le combat là où Alice a des unités ; focus à Bob')
check(any('Ambush' in b and 'Ambusher' in b for b in log()), 'journal : Ambush')
q("update game_cards set zone='defausse', bf_id=null where id = any(%s)", ([xm, an, d5],)); reset()

# ---------- Hidden (811) et carte cachée sur un champ non contrôlé (323.5a) ----------
fresh(); rr = runes(A, 'fury', 4); clear_bf(b1); q("update game_cards set controller=null where id=%s", (b1,))
xh = put(A, 'XH', 'main')
r, e = call(A, 'partie_cacher', p_game=g, p_card=xh, p_bf=b1, p_recycler=rr[:1]); check(e and 'contrôle' in e, 'cacher sur un champ non contrôlé : refus')
q("update game_cards set controller=%s where id=%s", (str(A), b1)); keep = put(A, 'XN', 'champ_bataille', b1)
r, e = call(A, 'partie_cacher', p_game=g, p_card=xh, p_bf=b1); check(e and 'toute couleur' in e, 'cacher sans payer : refus')
r, e = call(A, 'partie_cacher', p_game=g, p_card=xh, p_bf=b1, p_recycler=rr[:1])
check(not e and C(xh, 'face_down') and C(xh, 'hidden_turn') == 3, 'Hider caché sur Field 1 (1 puissance), tour 3')
check(any('Alice cache une carte sur Field 1' in b for b in log()) and not any('Hider' in b for b in log()), 'journal : carte cachée sans son nom')
stb = etat(B, g); x = [c for c in stb['cards'] if c['id'] == xh][0]
check(x['card'] is None and x['kw'] is None and x['ht'] is None, 'Bob ne voit ni la carte, ni ses mots-clés, ni son tour')
sta = etat(A, g); x = [c for c in sta['cards'] if c['id'] == xh][0]
check(x['kw'] == {'hidden': 1} and x['ht'] == 3, 'Alice voit sa carte cachée')
sh = put(A, 'SH', 'main')
r, e = call(A, 'partie_cacher', p_game=g, p_card=sh, p_bf=b1, p_recycler=rr[1:2]); check(e and 'déjà une carte face cachée' in e, 'deuxième carte cachée sur le même champ : refus')
r, e = call(A, 'partie_cacher', p_game=g, p_card=put(A, 'XN', 'main'), p_bf=b1, p_recycler=rr[1:2]); check(e and '[Hidden]' in e, 'carte sans Hidden : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=xh, p_zone='champ_bataille', p_bf=b1); check(e and '811.6' in e, 'jouer depuis face cachée le tour même : refus')
q("update games set turn_number=5 where id=%s", (g,))
r, e = call(A, 'partie_jouer', p_game=g, p_card=xh, p_zone='base')
check(not e and C(xh, 'zone') == 'champ_bataille' and C(xh, 'bf_id') == b1 and not C(xh, 'face_down') and C(xh, 'hidden_turn') is None,
      'tour suivant : joué depuis face cachée sans son coût (4 énergie, 1 puissance), sur Field 1')
check(any('Hider sur Field 1 (0 énergie) — depuis face cachée' in b for b in log()), 'journal : depuis face cachée, 0 énergie')
# Sort caché : cibles sur son champ seulement
r, e = call(A, 'partie_cacher', p_game=g, p_card=sh, p_bf=b1, p_recycler=rr[1:2]); check(not e, 'Hidden Zap caché sur Field 1')
q("update games set turn_number=7 where id=%s", (g,))
far = put(B, 'XN', 'base')
r, e = call(A, 'partie_jouer', p_game=g, p_card=sh, p_zone='chaine', p_cibles=[far]); check(e and '811.1.d' in e, 'sort caché : cible hors de son champ refusée')
r, e = call(A, 'partie_jouer', p_game=g, p_card=sh, p_zone='chaine', p_cibles=[keep]); check(not e and C(sh, 'zone') == 'chaine', 'sort caché : cible sur Field 1, posé sur la chaîne sans coût')
q("update game_cards set zone='defausse' where game_id=%s and zone='chaine'", (g,)); reset()
# Perte du contrôle : carte cachée défaussée
xh2 = put(A, 'XH', 'main'); rr = runes(A, 'fury', 2)
q("update game_cards set zone='defausse', bf_id=null where id=%s", (xh,))
call(A, 'partie_cacher', p_game=g, p_card=xh2, p_bf=b1, p_recycler=rr[:1])
q("update game_cards set zone='defausse', bf_id=null where id=%s", (keep,))
call(A, 'partie_modifier', p_game=g, p_card=put(A, 'XN'), p_quoi='puissance', p_delta=1)   # action quelconque : nettoyage
check(C(b1, 'controller') is None and C(xh2, 'zone') == 'defausse', 'plus d\'unité sur Field 1 : contrôle perdu, carte cachée défaussée (323.5a)')
check(any('Une carte face cachée (Alice) est défaussée' in b for b in log()), 'journal : carte cachée défaussée sans son nom')

# ---------- Temporary (816) ----------
reset(); xp = put(A, 'XP')
call(A, 'partie_passer_tour', p_game=g)
check(C(xp, 'zone') == 'base', 'tour de Bob : Temp (Alice) reste')
call(B, 'partie_passer_tour', p_game=g)
check(C(xp, 'zone') == 'defausse' and any('Temp (Alice) est détruit ([Temporary]' in b for b in log()), 'début du tour d\'Alice : Temp détruit')

# ---------- Spectateur et droits ----------
r, e = call(S, 'partie_motcle', p_game=g, p_card=xa, p_mot='tank', p_delta=1); check(e is not None, 'spectateur : geste refusé')
r, e = call(A, 'partie_motcle', p_game=g, p_card=xa, p_mot='hunt', p_delta=1); check(e and 'inconnu' in e, 'mot-clé hors liste : refus')

print(f"\n{ok} contrôles réussis.")
