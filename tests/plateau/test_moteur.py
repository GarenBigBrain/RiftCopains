#!/usr/bin/env python3
"""Essais hors ligne du moteur de l'étape B (Postgres local, schéma auth simulé)."""
import json, sys, uuid
import psycopg2

DSN = "host=/tmp/pg port=5433 user=postgres dbname=rift"
db = psycopg2.connect(DSN); db.autocommit = True
cur = db.cursor()
ok = 0
def check(cond, msg):
    global ok
    if not cond:
        print("ÉCHEC :", msg); sys.exit(1)
    ok += 1; print("ok", msg)

def q(sql, args=None):
    cur.execute(sql, args);
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
def q1(sql, args=None):
    r = q(sql, args); return r[0][0] if r else None

def call(uid, fn, **kw):
    """Appel d'une fonction en rôle authenticated ; renvoie (résultat, erreur)."""
    cur.execute("set role authenticated; select set_config('request.jwt.claim.sub', %s, false)", (str(uid),))
    try:
        args = ", ".join(f"{k} => %({k})s" for k in kw)
        cur.execute(f"select public.{fn}({args})", kw)
        return cur.fetchone()[0], None
    except psycopg2.Error as e:
        return None, e.pgerror.split("\n")[0]
    finally:
        cur.execute("reset role")

def etat(uid, g): r, e = call(uid, "partie_etat", p_game=g); assert not e, e; return r

# ---------- Données d'essai ----------
q("truncate public.games cascade; delete from public.deck_cards; delete from public.decks; delete from public.cards; delete from public.sets; delete from auth.users")
q("insert into public.sets (code, name_fr) values ('TST', 'Essai')")
def card(cid, name, types, doms=('fury',), sup=()):
    q("insert into public.cards (id, set_code, name_en, card_types, domains, super_types, energy) values (%s,'TST',%s,%s,%s,%s,2)",
      (cid, name, list(types), list(doms), list(sup)))
card('L1', 'Legend One', ['legend'], ['fury', 'chaos']); card('L2', 'Legend Two', ['legend'], ['calm', 'mind'])
card('C1', 'Champ One', ['unit'], sup=['champion']); card('C2', 'Champ Two', ['unit'], sup=['champion'])
for i in range(1, 14): card(f'U{i}', f'Unit {i}', ['unit'])
card('G1', 'Gear One', ['gear']); card('RF', 'Fury Rune', ['rune'], ['fury']); card('RC', 'Chaos Rune', ['rune'], ['chaos'])
for i in range(1, 7): card(f'B{i}', f'Field {i}', ['battlefield'], [])

A, B, S = (uuid.UUID(int=i) for i in (1, 2, 3))
for u, p in ((A, 'Alice'), (B, 'Bob'), (S, 'Sam')):
    q("insert into auth.users (id, email) values (%s, %s)", (str(u), p + '@x'))
    q("update public.profiles set pseudo = %s where id = %s", (p, str(u)))
def deck(owner, legend, champ, bfs):
    d = q1("insert into public.decks (author_id, name, format, legend_id) values (%s, 'Deck', 'construit', %s) returning id", (str(owner), legend))
    q("insert into public.deck_cards values (%s, %s, 'champion', 1)", (d, champ))
    for i in range(1, 14): q("insert into public.deck_cards values (%s, %s, 'principal', 3)", (d, f'U{i}'))
    q("insert into public.deck_cards values (%s, 'RF', 'runes', 6), (%s, 'RC', 'runes', 6)", (d, d))
    for b in bfs: q("insert into public.deck_cards values (%s, %s, 'champs_de_bataille', 1)", (d, b))
    return d
dA = deck(A, 'L1', 'C1', ['B1', 'B2', 'B3']); dB = deck(B, 'L2', 'C2', ['B4', 'B5', 'B6'])

# ---------- Lancement et mulligan ----------
g, e = call(A, 'partie_creer', p_adversaire=str(B)); check(not e, 'partie créée')
call(B, 'partie_repondre', p_game=g, p_accepte=True)
call(A, 'partie_choisir_deck', p_game=g, p_deck=dA, p_champ='B1')
r, e = call(B, 'partie_choisir_deck', p_game=g, p_deck=dB, p_champ='B5'); check(r == 'en_cours', 'partie lancée')
st = etat(A, g)
check(st['game']['phase'] == 'mulligan' and st['game']['turn'] == 0, 'phase mulligan, tour 0')
mainA = [c for c in st['cards'] if c['zone'] == 'main' and c['owner'] == str(A)]
check(len(mainA) == 4, 'main de 4 (Alice)')
check(not [c for c in st['cards'] if c['zone'] == 'main' and c['owner'] == str(B)], 'main de Bob cachée à Alice')
check(q1("select hand_count from game_players where game_id=%s and user_id=%s", (g, str(B))) == 4, 'main de 4 (Bob)')
check(any('Premier joueur' in l['body'] for l in st['log']), 'journal : lancement')
fp = q1("select first_player from games where id=%s", (g,)); fp = uuid.UUID(fp); sp = B if fp == A else A

r, e = call(A, 'partie_passer_tour', p_game=g); check(e and 'mulligan' in e, 'passer refusé pendant le mulligan')
r, e = call(B, 'partie_mulligan', p_game=g, p_cartes=[1, 2, 3]); check(e is not None, 'mulligan de 3 refusé')
two = [mainA[0]['id'], mainA[1]['id']]
r, e = call(A, 'partie_mulligan', p_game=g, p_cartes=two); check(not e, 'mulligan de 2 (Alice)')
pos = q("select zone, position from game_cards where id = any(%s)", (two,))
mx = q1("select max(position) from game_cards where game_id=%s and owner_id=%s and zone='deck'", (g, str(A)))
check(all(z == 'deck' for z, _ in pos) and sorted(p for _, p in pos) == [mx - 1, mx], 'cartes remises sous le deck')
check(q1("select hand_count from game_players where game_id=%s and user_id=%s", (g, str(A))) == 4, 'main toujours de 4')
r, e = call(A, 'partie_mulligan', p_game=g, p_cartes=[]); check(e is not None, 'second mulligan refusé')
check(q1("select phase from games where id=%s", (g,)) == 'mulligan', 'attente du second mulligan')
r, e = call(B, 'partie_mulligan', p_game=g, p_cartes=[]); check(not e, 'Bob garde sa main')
st = etat(fp, g)
check(st['game']['phase'] == 'action' and st['game']['turn'] == 1 and st['game']['turn_player'] == str(fp), 'tour 1 du premier joueur, phase Action')
runes = lambda u: q1("select count(*) from game_cards where game_id=%s and owner_id=%s and zone='runes'", (g, str(u)))
hand = lambda u: q1("select count(*) from game_cards where game_id=%s and owner_id=%s and zone='main'", (g, str(u)))
pts = lambda u: q1("select points from game_players where game_id=%s and user_id=%s", (g, str(u)))
check(runes(fp) == 2 and hand(fp) == 5, 'premier joueur : 2 runes, 5 cartes')

# ---------- Tours ----------
r, e = call(sp, 'partie_passer_tour', p_game=g); check(e and 'pas ton tour' in e, 'passer refusé hors de son tour')
q("update game_cards set exhausted = true where game_id=%s and owner_id=%s and zone='runes'", (g, str(fp)))
q("update game_cards set damage = 2 where game_id=%s and zone='champion'", (g,))
r, e = call(fp, 'partie_passer_tour', p_game=g); check(not e, 'premier joueur passe')
check(runes(sp) == 3 and hand(sp) == 5, 'second joueur : 3 runes au premier tour, 5 cartes')
check(q1("select max(damage) from game_cards where game_id=%s", (g,)) == 0, 'fin du tour : dégâts retirés')
check(q1("select bool_or(exhausted) from game_cards where game_id=%s and owner_id=%s and zone='runes'", (g, str(fp))), 'runes du premier joueur encore épuisées (pas son réveil)')
r, e = call(sp, 'partie_passer_tour', p_game=g); check(not e, 'second joueur passe')
check(not q1("select bool_or(exhausted) from game_cards where game_id=%s and owner_id=%s and zone='runes'", (g, str(fp))), 'réveil : runes redressées')
check(runes(fp) == 4 and runes(sp) == 3, 'canalisation de 2 ensuite (pas de bonus)')
check(q1("select turn_number from games where id=%s", (g,)) == 3, 'tour 3')

# ---------- Contrôle, conquête, tenue ----------
T, O = fp, sp
bfs = dict(q("select card_id, id from game_cards where game_id=%s and zone='champ_bataille' and bf_id is null", (g,)))
b1, b5 = bfs['B1'], bfs['B5']
units = lambda u: [x[0] for x in q("select id from game_cards where game_id=%s and owner_id=%s and zone='main' order by position", (g, str(u)))]
u = units(T)
# Étape D : l'arrivée sur un champ ouvre un affrontement ; le contrôle s'établit quand les deux joueurs ont passé
def passer_tout():
    for _ in range(4):
        pr = q1("select priority from games where id=%s", (g,))
        if not pr or q1("select sd_bf from games where id=%s", (g,)) is None: return
        r, e = call(uuid.UUID(pr), 'partie_passer', p_game=g); assert not e, e
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[0], p_zone='champ_bataille', p_bf=b1); check(not e, 'unité posée sur B1')
check(q1("select sd_bf from games where id=%s", (g,)) == b1 and q1("select controller from game_cards where id=%s", (b1,)) is None, 'affrontement ouvert sur B1, pas encore de contrôle')
passer_tout()
check(q1("select controller from game_cards where id=%s", (b1,)) == str(T) and pts(T) == 1, 'conquête de B1 : +1 point')
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[1], p_zone='champ_bataille', p_bf=b5); passer_tout()
check(pts(T) == 2, 'conquête de B5 : +1 point')
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[1], p_zone='base')
check(q1("select controller from game_cards where id=%s", (b5,)) is None, 'B5 vide : plus contrôlé')
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[1], p_zone='champ_bataille', p_bf=b5); passer_tout()
check(q1("select controller from game_cards where id=%s", (b5,)) == str(T) and pts(T) == 2, 'reprise de B5 le même tour : pas de second point')
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[2], p_zone='champ_bataille', p_bf=b1, p_cachee=True)
check(not e and pts(T) == 2 and q1("select sd_bf from games where id=%s", (g,)) is None, 'carte face cachée : sans effet sur le contrôle')
st = etat(O, g)
leak = [l['body'] for l in st['log'] if l['kind'] == 'geste' and 'Unit' in l['body'] and 'face cachée' in l['body']]
check(not leak, 'journal : carte face cachée jamais nommée')
call(T, 'partie_passer_tour', p_game=g)
uo = units(O)
r, e = call(O, 'partie_deplacer', p_game=g, p_card=uo[0], p_zone='champ_bataille', p_bf=b1)
check(q1("select controller from game_cards where id=%s", (b1,)) == str(T) and pts(O) == 0, 'B1 contesté : contrôle inchangé')
check(q1("select sd_combat from games where id=%s", (g,)) and q1("select attacker from games where id=%s", (g,)) == str(O), 'combat ouvert : Bob attaque')
call(O, 'partie_passer_tour', p_game=g)
check(pts(T) == 4, 'tenue de B1 et B5 au tour suivant : +2 points')

# ---------- Dernier point ----------
q("update game_players set points = 7 where game_id=%s and user_id=%s", (g, str(O)))
q("update game_players set points = 5 where game_id=%s and user_id=%s", (g, str(T)))
h0 = hand(O)
# Alice retire son unité de B1 pendant le combat → Bob reste seul, gagne le combat et conquiert
r, e = call(T, 'partie_deplacer', p_game=g, p_card=u[0], p_zone='base')
passer_tout()
check(q1("select controller from game_cards where id=%s", (b1,)) == str(O), 'Bob seul sur B1 : contrôle')
check(pts(O) == 7 and hand(O) == h0 + 1, 'dernier point refusé (B5 non marqué ce tour) : pioche à la place')
check(any('au lieu du dernier point' in l['body'] for l in etat(A, g)['log']), 'journal : dernier point')

# Alice : tient B5 au début de son tour (6 → 6), puis conquiert B1 avec tous les champs marqués
q("update game_players set points = 7 where game_id=%s and user_id=%s", (g, str(T)))
q("update game_players set points = 3 where game_id=%s and user_id=%s", (g, str(O)))
call(T, 'partie_passer_tour', p_game=g)        # tour de O : tient B1 → 4
check(pts(O) == 4, 'tenue de B1 par O')
call(O, 'partie_passer_tour', p_game=g)        # tour de T : tient B5 → 8 (tenue sans limite du dernier point)
check(q1("select status from games where id=%s", (g,)) == 'terminee' and q1("select winner from games where id=%s", (g,)) == str(T), 'victoire à 8 points par tenue')
check(q1("select end_reason from games where id=%s", (g,)) == 'victoire', 'fin : victoire')

# ---------- Partie 2 : égalité, Burn Out, corrections forcées, spectateur, abandon ----------
g2, e = call(A, 'partie_creer', p_adversaire=str(B)); call(B, 'partie_repondre', p_game=g2, p_accepte=True)
call(A, 'partie_choisir_deck', p_game=g2, p_deck=dA, p_champ='B2'); call(B, 'partie_choisir_deck', p_game=g2, p_deck=dB, p_champ='B4')
call(A, 'partie_mulligan', p_game=g2, p_cartes=[]); call(B, 'partie_mulligan', p_game=g2, p_cartes=[])
g = g2
r, e = call(A, 'partie_points', p_game=g, p_delta=1); check(not e and pts(A) == 1, 'correction +1')
r, e = call(A, 'partie_points', p_game=g, p_delta=-1); call(A, 'partie_points', p_game=g, p_delta=-1); check(pts(A) == 0, 'score jamais sous 0')
r, e = call(A, 'partie_points', p_game=g, p_delta=3); check(e is not None, 'correction de 3 refusée')
call(A, 'partie_forcer', p_game=g, p_raison='Redresser tout hors du Réveil')
lg = etat(B, g)['log']
check(sum(1 for l in lg if l['forced']) == 4, 'journal : actions forcées marquées')
q("update game_players set points = 8 where game_id=%s", (g,))
call(A, 'partie_redresser_tout', p_game=g)
check(q1("select status from games where id=%s", (g,)) == 'en_cours', 'égalité à 8 : la partie continue')
q("update game_players set points = 0 where game_id=%s", (g,))
q("update game_cards set zone='defausse' where game_id=%s and owner_id=%s and zone='deck'", (g, str(A)))
q("update game_cards set zone='defausse' where id = (select id from game_cards where game_id=%s and owner_id=%s and zone='runes' limit 1)", (g, str(A)))
nd = q1("select count(*) from game_cards gc join cards c on c.id = gc.card_id where game_id=%s and owner_id=%s and zone='defausse' and not 'rune' = any (c.card_types)", (g, str(A)))
h0 = hand(A)
r, e = call(A, 'partie_piocher', p_game=g); check(not e, 'pioche sur deck vide')
check(hand(A) == h0 + 1 and pts(B) == 1, 'Burn Out : pioche faite, adversaire +1')
check(q1("select count(*) from game_cards where game_id=%s and owner_id=%s and zone='defausse'", (g, str(A))) == 0, 'défausse vidée')
check(q1("select count(*) from game_cards where game_id=%s and owner_id=%s and zone='deck'", (g, str(A))) == nd - 1, 'cartes recyclées dans le deck (runes à part)')
check(q1("select deck_count from game_players where game_id=%s and user_id=%s", (g, str(A))) == nd - 1, 'compteur du deck à jour')
st = etat(S, g)
check(not [c for c in st['cards'] if c['zone'] == 'main' and not c['rev']] and st['game']['phase'] == 'action', 'spectateur : mains cachées, tour lisible')
r, e = call(S, 'partie_passer_tour', p_game=g); check(e is not None, 'spectateur : action refusée')
r, e = call(S, 'partie_points', p_game=g, p_delta=1); check(e is not None, 'spectateur : score refusé')
call(B, 'partie_quitter', p_game=g)
check(any('abandonne' in l['body'] for l in etat(A, g)['log']), 'journal : abandon')
r, e = call(A, 'partie_passer_tour', p_game=g); check(e is not None, 'partie terminée : plus d\'action')
print(f"\n{ok} contrôles réussis.")
