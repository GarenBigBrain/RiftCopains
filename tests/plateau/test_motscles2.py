#!/usr/bin/env python3
"""Essais hors ligne de l'étape E2 (Hunt et XP, Vision, Repeat, Flow, Empower).
À lancer après test_motscles.py (même base, migration_plateau_motscles2.sql comprise)."""
import json, uuid
src = open(__file__.replace('test_motscles2.py', 'test_moteur.py')).read()
exec(src.split('# ---------- Lancement')[0])

def txt(cid, t): q("update public.cards set text_en=%s where id=%s", (t, cid))
KW = lambda cid: q1("select public.partie_kw(%s)", (cid,))

# ---------- Lecture des mots-clés (lignes réelles relevées dans la base Riot le 2026-12-13) ----------
card('K1', 'Kw One', ['unit'])
cases = [
    ('<p>[Hunt 2] (When I conquer or hold, gain 2 XP.)<br />[Level 3][&gt;] I have +1 :rb_might: and [Deflect]. (While you have 3+ XP.)</p>', {'hunt': 2}),
    ('<p>[Hunt] (When I conquer or hold, gain 1 XP.)<br />Spend 2 XP: [Buff] me.</p>', {'hunt': 1}),
    ('<p>[Vision] (When you play me, look at the top card of your Main Deck. You may recycle it.)<br />[Shield] (+1 :rb_might: while I\'m a defender.)</p>', {'vision': 1, 'shield': 1}),
    ('<p>Your Mechs have [Vision]. (When you play us, look at the top card.)</p>', {}),
    ('<p>Kill a gear.<br />[Flow] :rb_energy_4::rb_rune_fury: (You may play this from your trash for its Flow cost. Then banish it.)</p>', {'flow': {'e': 4, 'p': {'fury': 1}}}),
    ('<p>When I conquer, give a spell in your trash [Flow] equal to its cost this turn. (You may play it.)</p>', {}),
    ('<p>[Repeat] :rb_energy_2::rb_rune_fury: (You may pay the additional cost to repeat this spell\'s effect.)</p>', {'repeat': [{'e': 2, 'p': {'fury': 1}}]}),
    ('<p>[Repeat] — :rb_energy_1: / :rb_rune_rainbow: / :rb_energy_1::rb_rune_rainbow: (You may pay each additional cost to repeat this spell\'s effect.)</p>',
     {'repeat': [{'e': 1, 'p': {}}, {'e': 0, 'p': {'any': 1}}, {'e': 1, 'p': {'any': 1}}]}),
    ('<p>[Repeat] — Discard 1 (You may pay the additional cost to repeat this spell\'s effect.)</p>', {'repeat': [{'e': 0, 'p': {}, 'alt': True}]}),
    ('<p>[Empower] :rb_energy_2::rb_rune_fury: (:rb_energy_2::rb_rune_fury:: Empower me. Use only if not Empowered.)</p>', {'empower': {'e': 2, 'p': {'fury': 1}, 'once': True}}),
    ('<p>[Empower] — Kill a friendly unit (Pay the cost: Empower me. Use only if not Empowered.)</p>', {'empower': {'e': 0, 'p': {}, 'alt': True, 'once': True}}),
    ('<p>[Empower] — :rb_exhaust: (Pay the cost: Empower this. Use only if not Empowered.)</p>', {'empower': {'e': 0, 'p': {}, 'x': True, 'once': True}}),
    ('<p>[Empower] :rb_energy_12:. This ability costs :rb_energy_1: less for each rune you control. (Pay the cost: Empower me. Use only if not Empowered.)</p>',
     {'empower': {'e': 12, 'p': {}, 'alt': True, 'once': True}}),
    ('<p>[Empower] — :rb_energy_1: or :rb_rune_body: (Pay either cost: Empower me. Use only if not Empowered.)</p>', {'empower': {'e': 1, 'p': {'body': 1}, 'alt': True, 'once': True}}),
    ('<p>[Empower] costs of your units here cost :rb_energy_1: or :rb_rune_rainbow: less.</p>', {}),
]
for t, exp in cases:
    txt('K1', t); got = KW('K1')
    check(got == exp, f'lecture : {t[3:50]}… → {exp}' + ('' if got == exp else f' (lu {got})'))

# ---------- Cartes d'essai ----------
def unit(cid, name, m, t='', e=0, p=0, doms=('fury',)):
    card(cid, name, ['unit'], list(doms)); q("update public.cards set might=%s, energy=%s, power=%s, text_en=%s where id=%s", (m, e, p, t, cid))
def gear(cid, name, t='', e=0, p=0, doms=('fury',)):
    card(cid, name, ['gear'], list(doms)); q("update public.cards set energy=%s, power=%s, text_en=%s where id=%s", (e, p, t, cid))
def spell(cid, name, t='', e=0, p=0, doms=('fury',)):
    card(cid, name, ['spell'], list(doms)); q("update public.cards set energy=%s, power=%s, text_en=%s where id=%s", (e, p, t, cid))
unit('H2', 'Hunter Two', 2, '<p>[Hunt 2] (When I conquer or hold, gain 2 XP.)</p>')
unit('H1', 'Hunter One', 1, '<p>[Hunt] (When I conquer or hold, gain 1 XP.)</p>')
unit('XN', 'Plain', 2)
unit('VU', 'Seer', 1, '<p>[Vision] (When you play me, look at the top card.)</p>', e=1)
unit('VA', 'Action Seer', 1, '<p>[Action] (Play on your turn or in showdowns.)<br />[Vision] (When you play me.)</p>', e=1)
gear('VG', 'Shells', '<p>[Vision] (When you play this.)</p>', e=1)
spell('RP', 'Double Hit', '<p>Deal 1.<br />[Repeat] :rb_energy_2: (You may pay the additional cost to repeat this spell\'s effect.)</p>', e=1)
spell('RQ', 'Square Up', '<p>Buff.<br />[Repeat] — Discard 1 (You may pay the additional cost.)</p>', e=1)
spell('RZ', 'Zap Reaction', '<p>[Reaction] (Play any time.)<br />Deal 2.<br />[Repeat] :rb_energy_1: (Repeat.)</p>', e=1)
spell('FL', 'Dredge Up', '<p>Draw 1.<br />[Flow] :rb_energy_2::rb_rune_fury: (You may play this from your trash for its Flow cost. Then banish it.)</p>', e=5)
spell('SN', 'Normal Spell', '', e=1)
unit('EM', 'Empowerer', 2, '<p>[Empower] :rb_energy_2: (:rb_energy_2:: Empower me. Use only if not Empowered.)<br />[Empowered][&gt;] I have +1 :rb_might:.</p>')
unit('EK', 'Kayle-like', 2, '<p>[Empower] :rb_energy_1: (:rb_energy_1:: Empower me.)</p>')
unit('EA', 'Grayback', 2, '<p>[Empower] — Kill a friendly unit (Pay the cost: Empower me. Use only if not Empowered.)</p>')
gear('EX', 'Hextech Disc', '<p>[Empower] — :rb_exhaust: (Pay the cost: Empower this. Use only if not Empowered.)</p>')
card('LE', 'Legend Emp', ['legend'], ['fury', 'chaos'])
txt('LE', '<p>[Empower] :rb_energy_1::rb_rune_rainbow: (:rb_energy_1::rb_rune_rainbow:: Empower this. Use only if not Empowered.)</p>')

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
XP = lambda u: q1("select xp from game_players where game_id=%s and user_id=%s", (g, str(u)))
log = lambda: [l['body'] for l in etat(A, g)['log']]
chaine = lambda: q("select id, effet, source, owner_id from game_cards where game_id=%s and zone='chaine' order by position", (g,))
fresh = lambda: q("update game_cards set exhausted=false where game_id=%s", (g,))
def reset(u=A, turn=3):
    q("update games set turn_player=%s, turn_number=%s, phase='action', sd_bf=null, sd_combat=false, sd_step=null, focus=null, priority=null, passes=0, resolving=null, attacker=null, defender=null, assign='{}', disarm='[]' where id=%s", (str(u), turn, g))
    q("update game_cards set contested_by=null where game_id=%s", (g,))
    q("update game_players set pool_energy=0, pool_power='{}' where game_id=%s", (g,))
    q("delete from game_cards where game_id=%s and zone='chaine'", (g,))
def clear_bf(bf):
    q("update game_cards set zone='defausse', bf_id=null, attached_to=null where game_id=%s and zone='champ_bataille' and bf_id=%s", (g, bf))
def runes(u, dom='fury', n=4, ex=False):
    q("update game_cards set zone='deck_runes' where game_id=%s and owner_id=%s and zone='runes'", (g, str(u)))
    rid = 'RF' if dom == 'fury' else 'RC'
    return [put(u, rid, 'runes', exhausted=ex) for _ in range(n)]
b1 = q1("select id from game_cards where game_id=%s and card_id='B1' and zone='champ_bataille'", (g,))
b5 = q1("select id from game_cards where game_id=%s and card_id='B5' and zone='champ_bataille'", (g,))
reset()

# ---------- Hunt et XP (823, 729-733) ----------
check(XP(A) == 0 and XP(B) == 0, 'XP de départ : 0')
q("update game_cards set controller=null where id in (%s,%s)", (b1, b5)); clear_bf(b1); clear_bf(b5)
h2, h1, pn = put(A, 'H2'), put(A, 'H1'), put(A, 'XN')
r, e = call(A, 'partie_bouger', p_game=g, p_cartes=[h2, h1, pn], p_zone='champ_bataille', p_bf=b5)
check(not e and G('sd_bf') == b5, 'Hunt : trois unités sur Field 5 (affrontement)')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
check(C(b5, 'controller') == str(A) and XP(A) == 3, 'conquête : Hunt 2 + Hunt 1 = 3 XP (Plain ne compte pas)')
check(any('conquiert Field 5 : +3 XP (Hunt : Hunter Two 2, Hunter One) → 3 XP' in b for b in log()), 'journal : XP de Hunt avec les unités')
st = etat(B, g); check(any(c['id'] == h2 and c['kw'] == {'hunt': 2} for c in st['cards']), 'état : Hunt lisible par l\'adversaire')
call(A, 'partie_passer_tour', p_game=g)
q("update games set phase='action' where id=%s", (g,))
call(B, 'partie_passer_tour', p_game=g)
check(XP(A) == 6 and any('tient Field 5 : +3 XP' in b for b in log()), 'tenue au début du tour : +3 XP (6)')
q("update game_cards set face_down=true where id=%s", (h1,))
reset(B); call(B, 'partie_passer_tour', p_game=g)
check(XP(A) == 8, 'tenue suivante : une unité face cachée ne donne pas d\'XP (6 + 2)')
q("update game_cards set face_down=false where id=%s", (h1,))

r, e = call(A, 'partie_xp', p_game=g, p_delta=-2); check(not e and XP(A) == 6, 'geste XP −2 (« Spend 2 XP ») libre')
check(any('Alice : −2 XP (effet de carte appliqué à la main) → 6 XP' in l['body'] and l['kind'] == 'geste' for l in etat(A, g)['log']), 'historique : geste XP')
r, e = call(B, 'partie_xp', p_game=g, p_delta=-1); check(e and 'sous 0' in e and XP(B) == 0, 'XP jamais sous 0')
r, e = call(B, 'partie_xp', p_game=g, p_delta=1); check(not e and XP(B) == 1, 'XP +1 hors de son tour : libre')
r, e = call(S, 'partie_xp', p_game=g, p_delta=1); check(e is not None, 'spectateur : refus')
r, e = call(A, 'partie_xp', p_game=g, p_delta=0); check(e is not None, 'variation nulle : refus')
check(q1("select count(*) from game_players where game_id=%s and xp > 0", (g,)) == 2, 'XP publique (game_players lisible par les 4)')
q("update game_cards set zone='defausse', bf_id=null where id in (%s,%s,%s)", (h2, h1, pn)); q("update game_cards set controller=null where id=%s", (b5,))

# ---------- Vision (817) : capacité sur la chaîne ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
top = lambda u: q1("select id from game_cards where game_id=%s and owner_id=%s and zone='deck' order by position, id limit 1", (g, str(u)))
bottom = lambda u: q1("select id from game_cards where game_id=%s and owner_id=%s and zone='deck' order by position desc, id desc limit 1", (g, str(u)))
t0 = top(A)
vu = put(A, 'VU', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=vu, p_zone='base', p_epuiser=rr[:1])
ch = chaine()
check(not e and C(vu, 'zone') == 'base' and len(ch) == 1 and ch[0][1] == 'vision' and ch[0][2] == vu, 'unité Vision jouée en base : capacité Vision sur la chaîne')
check(G('priority') == str(A) and C(ch[0][0], 'card_id') == 'VU', 'priorité à l\'auteur de la Vision')
st = etat(B, g); vis = [c for c in st['cards'] if c['zone'] == 'chaine'][0]
check(vis['effet'] == 'vision' and vis['src'] == vu and vis['card'] == 'VU' and vis['kw'] is None, 'état : la capacité se lit (effet, source)')
check(any('Seer en base' in b and 'Vision sur la chaîne' in b for b in log()), 'journal : Vision posée')
r, e = call(A, 'partie_vision', p_game=g, p_effet=ch[0][0], p_recycler=True); check(e and 'deux joueurs' in e, 'Vision avant les deux passes : refus')
call(A, 'partie_passer', p_game=g)
r, e = call(B, 'partie_passer', p_game=g)
check(not e and G('resolving') == ch[0][0], 'deux passes : la Vision se résout')
check(any('Vision de Seer se résout' in b for b in log()), 'journal : nom de la capacité')
r, e = call(B, 'partie_jouer', p_game=g, p_card=put(B, 'SN', 'main'), p_zone='chaine', p_force=False)
check(e and 'Vision de Seer se résout' in e, 'pendant la résolution : attente nommée « Vision de Seer »')
r, e = call(B, 'partie_vision', p_game=g, p_effet=ch[0][0], p_recycler=True); check(e is not None, 'l\'adversaire ne résout pas la Vision')
r, e = call(A, 'partie_vision', p_game=g, p_effet=ch[0][0], p_recycler=True)
check(not e and bottom(A) == t0 and top(A) != t0, 'Vision : carte du dessus recyclée (dessous du deck)')
check(not chaine() and G('resolving') is None and G('priority') is None, 'capacité retirée de la chaîne, état ouvert')
check(q1("select count(*) from game_cards where game_id=%s and card_id='VU'", (g,)) == 1, 'aucune carte en double (la Vision n\'était pas une carte)')
check(any('regarde la carte du dessus de son deck (Vision) et la recycle' in b for b in log()) and any('résout Vision de Seer' in b for b in log()), 'journal : Vision résolue sans nommer la carte vue')
t1 = top(A)
vg = put(A, 'VG', 'main')
call(A, 'partie_jouer', p_game=g, p_card=vg, p_zone='base', p_epuiser=rr[1:2])
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_vision', p_game=g, p_effet=chaine()[0][0], p_recycler=False)
check(not e and top(A) == t1 and not chaine(), 'équipement Vision : carte laissée dessus')
# Vision posée pendant un affrontement : le focus ne passe qu'une fois (après la résolution, 346.1)
reset(); fresh(); clear_bf(b1); q("update game_cards set controller=null where id=%s", (b1,))
mv = put(A, 'XN')
call(A, 'partie_bouger', p_game=g, p_cartes=[mv], p_zone='champ_bataille', p_bf=b1)
check(G('sd_bf') == b1 and G('focus') == str(A), 'affrontement sur Field 1 : focus à Alice')
va = put(A, 'VA', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=va, p_zone='base', p_epuiser=rr[2:3])
check(not e and G('focus') == str(A) and G('priority') == str(A) and chaine()[0][1] == 'vision', 'unité [Action] Vision en affrontement : focus gardé, priorité à Alice')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
call(A, 'partie_vision', p_game=g, p_effet=chaine()[0][0], p_recycler=False)
check(G('focus') == str(B) and G('priority') == str(B), 'après la Vision : focus à Bob')
call(B, 'partie_passer', p_game=g); call(A, 'partie_passer', p_game=g)
check(G('sd_bf') is None and C(b1, 'controller') == str(A), 'affrontement terminé, conquête')
# Vision retirée par un geste (contrée à la main)
reset(); fresh()
call(A, 'partie_jouer', p_game=g, p_card=put(A, 'VU', 'main'), p_zone='base', p_force=True)
vid = chaine()[0][0]
r, e = call(A, 'partie_deplacer', p_game=g, p_card=vid, p_zone='defausse')
check(not e and not chaine() and C(vid, 'id') is None, 'Vision retirée de la chaîne par un geste : elle disparaît (pas de carte en défausse)')

# ---------- Repeat (820) ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
rp = put(A, 'RP', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rp, p_zone='chaine', p_epuiser=rr[:2], p_opts=json.dumps({'repeat': [0]}))
check(e and '1 énergie' in e, 'Repeat (+2 énergie) : 2 runes pour 3 énergie, refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rp, p_zone='chaine', p_epuiser=rr[:3], p_opts=json.dumps({'repeat': [0]}))
check(not e and C(rp, 'zone') == 'chaine' and C(rp, 'repeats') == 1, 'Repeat payé (1 + 2 énergie) : sort marqué sur la chaîne')
check([c for c in etat(B, g)['cards'] if c['id'] == rp][0]['rp'] == 1, 'état : Repeat lisible par l\'adversaire')
check(any('Double Hit sur la chaîne' in b and 'Repeat payé : effet appliqué 2 fois' in b for b in log()), 'journal : Repeat au jeu')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_resoudre', p_game=g, p_card=rp)
check(not e and C(rp, 'zone') == 'defausse' and C(rp, 'repeats') == 0, 'résolu : défausse, marque Repeat retirée')
check(any('résout Double Hit (effet appliqué à la main 2 fois : Repeat)' in b for b in log()), 'journal : Repeat à la résolution')
reset(); fresh()
rp2 = put(A, 'RP', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rp2, p_zone='chaine', p_epuiser=rr[:1], p_opts=json.dumps({'repeat': [1]})); check(e and '820' in e, 'Repeat : coût inexistant refusé')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rp2, p_zone='chaine', p_epuiser=rr[:1], p_opts=json.dumps({'repeat': [0, 0]})); check(e and '820' in e, 'Repeat : même coût payé deux fois, refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=put(A, 'SN', 'main'), p_zone='chaine', p_opts=json.dumps({'repeat': [0]})); check(e and '[Repeat]' in e, 'Repeat sur un sort sans le mot-clé : refus')
rq = put(A, 'RQ', 'main')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rq, p_zone='chaine', p_epuiser=rr[:1], p_opts=json.dumps({'repeat': [0]})); check(e and 'spécial' in e, 'Repeat « Discard 1 » : coût spécial, refus sans « Forcer »')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rq, p_zone='chaine', p_epuiser=rr[:1], p_force=True, p_opts=json.dumps({'repeat': [0]})); check(not e and C(rq, 'repeats') == 1, 'Repeat « Discard 1 » forcé')
call(A, 'partie_resoudre', p_game=g, p_card=rq, p_force=True)

# ---------- Flow (829) ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
fl = put(A, 'FL', 'defausse')
check([c for c in etat(B, g)['cards'] if c['id'] == fl][0]['kw'] == {'flow': {'e': 2, 'p': {'fury': 1}}}, 'état : Flow lisible sur la carte en défausse')
r, e = call(A, 'partie_jouer', p_game=g, p_card=fl, p_zone='chaine', p_epuiser=rr[:2])
check(e and 'Fureur' in e, 'Flow : coût de Flow (2 énergie + 1 Fureur) et non le coût de la carte (5)')
r, e = call(A, 'partie_jouer', p_game=g, p_card=fl, p_zone='chaine', p_epuiser=rr[:2], p_recycler=rr[:1])
check(not e and C(fl, 'zone') == 'chaine' and C(fl, 'flow'), 'Flow payé : sort joué depuis la défausse')
check([c for c in etat(B, g)['cards'] if c['id'] == fl][0]['fl'] is True, 'état : Flow signalé sur la chaîne')
check(any('Dredge Up sur la chaîne' in b and 'Flow : depuis la défausse, banni ensuite' in b for b in log()), 'journal : Flow')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_resoudre', p_game=g, p_card=fl)
check(not e and C(fl, 'zone') == 'bannissement' and not C(fl, 'flow'), 'résolu : banni au lieu d\'aller en défausse')
check(any('résout Dredge Up (effet appliqué à la main), puis le bannit (Flow)' in b for b in log()), 'journal : bannissement')
reset(); fresh()
fl2 = put(A, 'FL', 'defausse')
call(A, 'partie_jouer', p_game=g, p_card=fl2, p_zone='chaine', p_force=True)
r, e = call(A, 'partie_deplacer', p_game=g, p_card=fl2, p_zone='main')
check(not e and C(fl2, 'zone') == 'bannissement', 'sort Flow renvoyé en main par un geste (contré) : banni à la place (829.1.b.1)')
reset(); fresh()
r, e = call(A, 'partie_jouer', p_game=g, p_card=put(A, 'SN', 'defausse'), p_zone='chaine', p_epuiser=rr[:1]); check(e and '829' in e, 'sort sans Flow depuis la défausse : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=put(A, 'XN', 'defausse'), p_zone='base', p_force=True); check(e and '829' in e, 'unité depuis la défausse : refus, même forcé')
fl3 = put(A, 'FL', 'defausse'); reset(B)
r, e = call(A, 'partie_jouer', p_game=g, p_card=fl3, p_zone='chaine', p_epuiser=rr[:2], p_recycler=rr[:1])
check(e and 'pas ton tour' in e, 'Flow ne change pas le moment : sort normal hors de son tour refusé (829.1.b.2)')

# ---------- Empower (827) ----------
reset(); fresh(); rr = runes(A, 'fury', 4)
em = put(A, 'EM')
r, e = call(A, 'partie_empower', p_game=g, p_card=em, p_epuiser=rr[:1]); check(e and 'énergie' in e, 'Empower (2 énergie) avec 1 rune : refus')
r, e = call(A, 'partie_empower', p_game=g, p_card=em, p_epuiser=rr[:2])
ch = chaine()
check(not e and len(ch) == 1 and ch[0][1] == 'empower' and ch[0][2] == em and G('priority') == str(A), 'Empower payé : capacité sur la chaîne, priorité à Alice')
check(not C(em, 'empowered'), 'pas encore Empowered (avant la résolution)')
check(any('active Empower de Empowerer (2 énergie' in b for b in log()), 'journal : Empower activé')
r, e = call(A, 'partie_empower', p_game=g, p_card=em, p_epuiser=rr[2:4], p_force=False); check(e is not None, 'second Empower pendant la chaîne : refus')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_resoudre', p_game=g, p_card=ch[0][0])
check(not e and C(em, 'empowered') and not chaine(), 'résolu : Empowerer devient Empowered')
check([c for c in etat(B, g)['cards'] if c['id'] == em][0]['emp'] is True, 'état : Empowered lisible par l\'adversaire')
check(any('résout Empower : Empowerer devient Empowered' in b for b in log()), 'journal : Empowered')
r, e = call(A, 'partie_empower', p_game=g, p_card=em, p_epuiser=rr[2:4]); check(e and 'déjà Empowered' in e, 'Use only if not Empowered : refus')
ek = put(A, 'EK'); q("update game_cards set empowered=true where id=%s", (ek,))
r, e = call(A, 'partie_empower', p_game=g, p_card=ek, p_epuiser=rr[2:3]); check(not e, 'sans « Use only if not Empowered » : de nouveau permis (827.1.c.5)')
reset(); fresh()
r, e = call(A, 'partie_empower', p_game=g, p_card=put(A, 'EA'), p_epuiser=rr[:1]); check(e and 'spécial' in e, 'Empower « Kill a friendly unit » : coût spécial, refus sans « Forcer »')
ex_ = put(A, 'EX', exhausted=True)
r, e = call(A, 'partie_empower', p_game=g, p_card=ex_); check(e and '415.4' in e, 'Empower « :rb_exhaust: » sur une carte épuisée : refus')
q("update game_cards set exhausted=false where id=%s", (ex_,))
r, e = call(A, 'partie_empower', p_game=g, p_card=ex_); check(not e and C(ex_, 'exhausted'), 'Empower « :rb_exhaust: » : la carte s\'épuise (coût)')
reset(); fresh()
r, e = call(A, 'partie_empower', p_game=g, p_card=put(A, 'XN'), p_force=True); check(e and '[Empower]' in e, 'carte sans Empower : refus, même forcé')
r, e = call(A, 'partie_empower', p_game=g, p_card=put(A, 'EM', 'main'), p_force=True); check(e and 'en jeu' in e, 'Empower depuis la main : refus')
reset(B)
r, e = call(A, 'partie_empower', p_game=g, p_card=put(A, 'EK'), p_epuiser=rr[:1]); check(e and 'pas ton tour' in e, 'hors de son tour : refus (310.1.a)')
reset(); fresh()
call(A, 'partie_jouer', p_game=g, p_card=put(A, 'SN', 'main'), p_zone='chaine', p_epuiser=rr[:1])
r, e = call(A, 'partie_empower', p_game=g, p_card=put(A, 'EK'), p_epuiser=rr[1:2]); check(e and '338.1.a' in e, 'pendant une chaîne : refus (338.1.a)')
reset(); fresh()
lg = put(A, 'LE', 'legende')
r, e = call(A, 'partie_empower', p_game=g, p_card=lg, p_epuiser=rr[:1], p_recycler=rr[:1])
check(not e and chaine()[0][2] == lg, 'Légende avec Empower (1 énergie + 1 toute couleur)')
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
call(A, 'partie_resoudre', p_game=g, p_card=chaine()[0][0]); check(C(lg, 'empowered'), 'Légende Empowered')
reset(); fresh(); rr = runes(A, 'fury', 4)
ek2 = put(A, 'EK')
r, e = call(A, 'partie_empower', p_game=g, p_card=ek2, p_epuiser=rr[:1]); check(not e, 'Empower de Kayle-like activé')
q("update game_cards set zone='main' where id=%s", (ek2,))
call(A, 'partie_passer', p_game=g); call(B, 'partie_passer', p_game=g)
r, e = call(A, 'partie_resoudre', p_game=g, p_card=chaine()[0][0])
check(not e and not C(ek2, 'empowered') and any('sans effet, la carte n\'est plus en jeu' in b for b in log()), 'source partie avant la résolution : sans effet')
q("update game_cards set zone='base' where id=%s", (em,))
r, e = call(A, 'partie_deplacer', p_game=g, p_card=em, p_zone='main')
check(not e and not C(em, 'empowered'), 'carte Empowered renvoyée en main : statut perdu')
q("update game_cards set zone='base' where id=%s", (em,))
r, e = call(B, 'partie_empowered', p_game=g, p_card=em, p_on=True); check(not e and C(em, 'empowered'), 'geste : Bob rend une carte d\'Alice Empowered (effet à la main)')
r, e = call(B, 'partie_empowered', p_game=g, p_card=em, p_on=False); check(not e and not C(em, 'empowered'), 'geste : statut retiré (Lacerate)')
check(any('retire le statut Empowered de Empowerer (Alice)' in l['body'] and l['kind'] == 'geste' for l in etat(A, g)['log']), 'historique : geste Empowered')
r, e = call(S, 'partie_empowered', p_game=g, p_card=em, p_on=True); check(e is not None, 'spectateur : refus')

print(f"\n{ok} contrôles réussis.")
