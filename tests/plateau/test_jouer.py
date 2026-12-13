#!/usr/bin/env python3
"""Essais hors ligne de l'étape C (jouer une carte) : à lancer après test_moteur.py (même base)."""
import uuid
src = open(__file__.replace('test_jouer.py', 'test_moteur.py')).read()
exec(src.split('# ---------- Lancement')[0])

# Cartes de l'étape C
def cost(cid, e, p, doms=None):
    q("update public.cards set energy=%s, power=%s where id=%s", (e, p, cid))
    if doms: q("update public.cards set domains=%s where id=%s", (doms, cid))
cost('U1', 2, 1); cost('U2', 1, 0); cost('U3', 1, 1, ['fury', 'chaos']); cost('G1', 1, 0); cost('C1', 1, 0)
card('S1', 'Plain Spell', ['spell']); cost('S1', 1, 0)
card('S2', 'Quick Spell', ['spell'], ['chaos']); cost('S2', 0, 1)
q("update public.cards set text_en = '<p>[Reaction] (Play any time, even before spells and abilities resolve.)<br />Do a thing.</p>' where id='S2'")
card('S3', 'Hidden Quick', ['spell'], ['chaos']); cost('S3', 0, 0)
q("update public.cards set text_en = '<p>[Hidden] (Hide now.)<br />[Reaction] (Play any time.)<br />Stuff.</p>' where id='S3'")
q("update public.cards set text_en = '<p>Your spells gain [Reaction].</p>' where id='S1'")

g, e = call(A, 'partie_creer', p_adversaire=str(B))
call(B, 'partie_repondre', p_game=g, p_accepte=True)
call(A, 'partie_choisir_deck', p_game=g, p_deck=dA, p_champ='B1')
call(B, 'partie_choisir_deck', p_game=g, p_deck=dB, p_champ='B5')
q("update games set first_player=%s, turn_player=%s where id=%s", (str(A), str(A), g))
def put(u, cid, zone='main'):
    return q1("insert into game_cards (game_id, owner_id, card_id, zone, position) values (%s,%s,%s,%s,100) returning id", (g, str(u), cid, zone))
u1 = put(A, 'U1')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u1, p_zone='base'); check(e and 'Mulligan' in e, 'mulligan : jouer refusé')
call(A, 'partie_mulligan', p_game=g, p_cartes=[]); call(B, 'partie_mulligan', p_game=g, p_cartes=[])
check(q1("select turn_player from games where id=%s", (g,)) == str(A), 'tour 1 : Alice')

# Runes d'Alice connues : 2 Fureur, 1 Chaos
q("update game_cards set zone='deck_runes' where game_id=%s and owner_id=%s and zone='runes'", (g, str(A)))
rf1, rf2, rc1 = put(A, 'RF', 'runes'), put(A, 'RF', 'runes'), put(A, 'RC', 'runes')
z = lambda i: q1("select zone from game_cards where id=%s", (i,))
ex = lambda i: q1("select exhausted from game_cards where id=%s", (i,))
pool = lambda u: q("select pool_energy, pool_power from game_players where game_id=%s and user_id=%s", (g, str(u)))[0]
log = lambda: [l['body'] for l in etat(A, g)['log']]

r, e = call(A, 'partie_jouer', p_game=g, p_card=u1, p_zone='base'); check(e and 'insuffisantes' in e and 'énergie' in e and 'puissance Fureur' in e, 'coût non couvert : refus détaillé')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u1, p_zone='base', p_epuiser=[rf1, rf2], p_recycler=[rc1])
check(e and 'puissance Fureur' in e and not ex(rf1) and z(rc1) == 'runes', 'mauvais domaine refusé, rien n\'a bougé')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u1, p_zone='base', p_epuiser=[rf1, rf2], p_recycler=[rf1])
check(not e, 'unité payée : 2 épuisées + 1 recyclée (même rune)')
check(z(u1) == 'base' and ex(u1), 'unité en base, épuisée (143.4)')
check(z(rf1) == 'deck_runes' and ex(rf2) and not ex(rf1), 'rune recyclée sous le deck de runes, l\'autre épuisée')
check(q1("select position from game_cards where id=%s", (rf1,)) == q1("select max(position) from game_cards where game_id=%s and owner_id=%s and zone='deck_runes'", (g, str(A))), 'rune recyclée en dessous')
check(pool(A) == (0, {}), 'réserve vide après paiement exact')
check(any('joue Unit 1 en base (2 énergie, 1 Fureur ; runes : 2 épuisées, 1 recyclée)' in b for b in log()), 'journal : carte jouée et paiement')

r, e = call(A, 'partie_jouer', p_game=g, p_card=u1, p_zone='base'); check(e and 'main' in e, 'carte déjà en jeu : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=rc1, p_zone='base', p_force=True); check(e is not None, 'une rune ne se joue pas, même forcée')
dz = put(A, 'U2', 'defausse')
r, e = call(A, 'partie_jouer', p_game=g, p_card=dz, p_zone='base', p_force=True); check(e is not None, 'depuis la défausse : refus, même forcé')

# Réserve : surplus gardé, puis utilisé
u2 = put(A, 'U2')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u2, p_zone='base', p_epuiser=[rc1], p_recycler=[rc1])
check(not e and pool(A) == (0, {'chaos': 1}), 'surplus de puissance gardé en réserve')
u3 = put(A, 'U3')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u3, p_zone='base'); check(e and 'énergie' in e and 'Fureur ou Chaos' not in e, 'carte à 2 domaines : puissance Chaos de la réserve acceptée')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u3, p_zone='base', p_force=True)
check(not e and z(u3) == 'base' and pool(A) == (0, {}), 'forcée : jouée, réserve utilisée')
lg = etat(A, g)['log'][-1]
check(lg['forced'] and 'coût non payé : 1 énergie' in lg['body'], 'journal : coût non payé, action forcée')

# Emplacement
rf3 = put(A, 'RF', 'runes'); rf4 = put(A, 'RF', 'runes'); rf5 = put(A, 'RF', 'runes')
b1 = q1("select id from game_cards where game_id=%s and card_id='B1' and zone='champ_bataille'", (g,))
u4 = put(A, 'U2')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u4, p_zone='champ_bataille', p_bf=b1, p_epuiser=[rf3]); check(e and 'contrôles' in e, 'champ non contrôlé : refus')
q("update game_cards set controller=%s where id=%s", (str(A), b1))
r, e = call(A, 'partie_jouer', p_game=g, p_card=u4, p_zone='champ_bataille', p_bf=b1, p_epuiser=[rf3])
check(not e and z(u4) == 'champ_bataille' and ex(u4) and q1("select bf_id from game_cards where id=%s", (u4,)) == b1, 'unité jouée sur un champ contrôlé, épuisée')
g1 = put(A, 'G1')
r, e = call(A, 'partie_jouer', p_game=g, p_card=g1, p_zone='champ_bataille', p_bf=b1, p_epuiser=[rf4]); check(e and 'base' in e, 'équipement sur un champ : refus')
r, e = call(A, 'partie_jouer', p_game=g, p_card=g1, p_zone='base', p_epuiser=[rf4]); check(not e and z(g1) == 'base' and not ex(g1), 'équipement en base, prêt (149.1)')
u6 = put(A, 'U2')
r, e = call(A, 'partie_jouer', p_game=g, p_card=u6, p_zone='base', p_epuiser=[rf4]); check(e and 'Runes invalides' in e, 'épuiser une rune épuisée : refus')
c1 = q1("select id from game_cards where game_id=%s and owner_id=%s and zone='champion'", (g, str(A)))
r, e = call(A, 'partie_jouer', p_game=g, p_card=c1, p_zone='base', p_epuiser=[rf5], p_recycler=[rf4, rf5])
check(not e and z(c1) == 'base' and pool(A) == (0, {'fury': 2}), 'Champion joué depuis sa zone ; 2 Fureur en réserve')

# Moments, chaîne, cibles
s1 = put(A, 'S1'); s2b = put(B, 'S2'); u5 = put(B, 'U2'); rcb = put(B, 'RC', 'runes')
r, e = call(B, 'partie_jouer', p_game=g, p_card=u5, p_zone='base', p_force=False); check(e and 'pas ton tour' in e, 'hors de son tour : unité refusée')
check(not q1("select public.partie_mot('S1', 'Reaction')") and q1("select public.partie_mot('S3', 'Reaction')"), '[Reaction] lu en tête du texte seulement')
hA = put(A, 'U2')
r, e = call(B, 'partie_jouer', p_game=g, p_card=s2b, p_zone='base', p_recycler=[rcb], p_cibles=[hA]); check(e and 'Cibles invalides' in e, 'cible dans une main : refus')
r, e = call(B, 'partie_jouer', p_game=g, p_card=s2b, p_zone='base', p_recycler=[rcb], p_cibles=[s2b]); check(e and 'Cibles invalides' in e, 'le sort ne se cible pas lui-même')
r, e = call(B, 'partie_jouer', p_game=g, p_card=s2b, p_zone='base', p_recycler=[rcb], p_cibles=[u1, b1])
check(not e and z(s2b) == 'chaine', '[Reaction] jouée au tour adverse : sur la chaîne')
st = etat(S, g)
ch = [c for c in st['cards'] if c['zone'] == 'chaine']
check(len(ch) == 1 and ch[0]['card'] == 'S2' and ch[0]['tg'] == [u1, b1], 'spectateur : sort et cibles visibles')
check(any('cibles : Unit 1 (Alice), Field 1 (Alice)' in b for b in log()), 'journal : cibles nommées')
r, e = call(A, 'partie_jouer', p_game=g, p_card=s1, p_zone='base', p_recycler=[]); check(e and 'chaîne' in e, 'chaîne non vide : sort normal refusé (état fermé)')
s3 = put(A, 'S3')
r, e = call(A, 'partie_jouer', p_game=g, p_card=s3, p_zone='base', p_cibles=[s2b]); check(not e, 'réaction à la réaction : ciblage d\'un sort de la chaîne')
r, e = call(B, 'partie_resoudre', p_game=g, p_card=s2b); check(e and 'dernier' in e, 'résolution : le dernier ajouté d\'abord')
r, e = call(B, 'partie_resoudre', p_game=g, p_card=s3); check(e and 'pas ta carte' in e, 'résoudre le sort adverse : refus')
r, e = call(A, 'partie_resoudre', p_game=g, p_card=s3); check(not e and z(s3) == 'defausse', 'sort résolu → défausse (157)')
check(q1("select targets from game_cards where id=%s", (s3,)) is None, 'cibles effacées à la résolution')
r, e = call(B, 'partie_resoudre', p_game=g, p_card=s2b); check(not e and z(s2b) == 'defausse', 'second sort résolu')
r, e = call(A, 'partie_jouer', p_game=g, p_card=s1, p_zone='base', p_epuiser=[], p_force=False)
check(e and 'énergie' in e, 'sort normal : coût exigé (réserve : Fureur seulement)')
rf6 = put(A, 'RF', 'runes')
r, e = call(A, 'partie_jouer', p_game=g, p_card=s1, p_zone='champ_bataille', p_bf=b1, p_epuiser=[rf6]); check(not e and z(s1) == 'chaine', 'un sort va toujours sur la chaîne')
call(A, 'partie_deplacer', p_game=g, p_card=s1, p_zone='defausse')
check(z(s1) == 'defausse' and q1("select targets from game_cards where id=%s", (s1,)) is None, 'geste : sort retiré de la chaîne, cibles effacées')
r, e = call(S, 'partie_jouer', p_game=g, p_card=u5, p_zone='base'); check(e is not None, 'spectateur : jouer refusé')

# Fin de tour : réserves vidées
check(pool(A)[1] == {'fury': 2}, 'réserve encore pleine pendant le tour')
r, e = call(A, 'partie_passer_tour', p_game=g); check(not e, 'Alice passe')
check(pool(A) == (0, {}), 'réserve vidée au début de la phase Action suivante (316.3)')
r, e = call(B, 'partie_jouer', p_game=g, p_card=u5, p_zone='base', p_force=True); check(not e and z(u5) == 'base', 'tour de Bob : jouer forcé possible')
print(f"\n{ok} contrôles réussis.")
