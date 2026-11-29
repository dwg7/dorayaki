#!/usr/bin/env python3
"""E036: writes demo/shots/shipyards.json (python3 scripts/shots/shipyards.py [out.json]); prints the leg lengths.

Waypoints of the shipyards tour: three connected tracks.

A  around the Sasebo yard, looking at it (look_at S), radius L, ending at W on the transit line.
B  the transit, looking L ahead along its path: W -> S (the camera looks at S at the joint) -> down Sasebo Bay -> between the Hario
   towers -> south to the wide Hario Strait -> east through the narrows over the Saikai bridges -> a right turn over Saikai -> west to
   the bay east of Oshima -> in from the south-east, straight at the cranes O (the camera ends L before O, looking at it).
   On the way down the bay: a pan along the front of the Huis Ten Bosch hotel and a full turn round the HTB tower (E038).
Heights: the highest splat within 60 m of B's path in the 01JE z17 tiles (EXPERIMENTS.md, E036); the camera at least 35 m above it.
C  round the sea side of the Oshima cranes, looking at them (look_at O), from J (L south-east of O).
At each joint the camera's place and the point it looks at are the same on both sides; planned tracks start and end at rest.
"""
import math, json, sys
KY = 6378137 * math.pi / 180   # the player's metres (shot-player localPath: a sphere of radius 6378137)
KX = KY * math.cos(math.radians(33.1))   # for bearings and lengths only (a flat frame around the area)
def xy(p): return (p[0] * KX, p[1] * KY)
def ll(q): return [round(q[0] / KX, 6), round(q[1] / KY, 6)]
def u(b): b = math.radians(b); return (math.sin(b), math.cos(b))
def add(p, b, d): k = KY * math.cos(math.radians(p[1])); v = u(b); return [round(p[0] + v[0] * d / k, 6), round(p[1] + v[1] * d / KY, 6)]
def brg(a, b): p, q = xy(a), xy(b); return math.degrees(math.atan2(q[0] - p[0], q[1] - p[1])) % 360
def dist(a, b): p, q = xy(a), xy(b); return math.hypot(q[0] - p[0], q[1] - p[1])

L = 600          # lead of the transit = radius at the joints
ALT = 160       # camera height above the path's height (B) or above the ground (A, C)
S = [129.7215, 33.1505]
GS, GO = 0, 0    # ground at S and O (the DEM gives about 1 m: the joints then match within a metre)
T1, T2, T3 = [129.751283, 33.065287], [129.753119, 33.067551], [129.749867, 33.067737]
M23 = [(T2[0] + T3[0]) / 2, (T2[1] + T3[1]) / 2]
M12 = [(T1[0] + T2[0]) / 2, (T1[1] + T2[1]) / 2]
into = brg(M23, M12)
approach = add(M23, (into + 180) % 360, 900)
toward = brg(S, approach)
W = add(S, (toward + 180) % 360, L)
mid_bay = add(S, toward, 4000)
N1 = [129.7566, 33.0556]     # the narrows (Saikai bridges)
W1 = [129.7511, 33.0588]     # the wide Hario Strait

# After the towers: south to the wide strait (W1), east through the narrows (N1) over the Saikai bridges, out over the water east of
# them (E1), then a right turn over the Saikai land (TP) and west to the bay east of Oshima (B1).
E1 = [129.7625, 33.0484]
TP = add(E1, 230, 1200)
B1 = [129.6486, 33.0421]
def between(p, q, f): a, b = xy(p), xy(q); return ll((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
SK1, SK2 = between(TP, B1, 0.35), between(TP, B1, 0.75)
# Huis Ten Bosch (hfu, 2026-11-29): over the 158 m hill of east Hario, high round the back of Hotel Okura JR Huis Ten Bosch to the
# strait, then a pan along its front (the south face with the two towers, seen across the canal; tops about 74 m above sea level), east
# to west 155 m south of it, the gaze on the hotel; on west, and a full turn round the Domtoren (a splat column at T_HTB, top about
# 110 m) anticlockwise at 250 m, entering and leaving on its north side, the gaze on the tower's middle (the track's `pois`).
# East to west, not west to east: the gaze looks lead_m along the path, and a path that turns back south within that distance of the
# pan puts the point it looks at opposite the hotel (the gaze then flipped, or with the release of E036 left the hotel mid-pan).
T_HTB = [129.786030, 33.084524]
HOTEL = [129.7939, 33.0896]
HTB = ([("htb_hill", [129.7775, 33.0896]), ("hotel_n", [129.7905, 33.0945]), ("hotel_ne", [129.7962, 33.0912]), ("hotel_e", [129.7968, 33.0880]),
        ("hotel_w", [129.7912, 33.0880])]
       + [(f"htb{b}", add(T_HTB, b % 360, 250)) for b in range(370, 370 - 360 - 36, -35)])  # 10, 335, ..., 20, 345
# Oshima (hfu, 2026-11-29): the cranes on the sea side (85 to 115 m tall, along the east quay at 129.628 to 129.634) rather than the
# sheds inland: O is the middle of the crane line; the transit comes in low over the water from the south-east straight at it (the
# last leg in line with the joint, so the rounding of a corner does not move the joint), and the yard's circle keeps to the sea side,
# below the crane tops (C_ALT).
O = [129.6320, 33.0490]
JB = 150         # the bearing from O of the joint between B and C
C_ALT = 100
wB = [("W", W), ("S", S), ("S2", add(S, toward, 300)), ("mid_bay", mid_bay)] + HTB + [("approach", approach), ("M23", M23), ("M12", M12), ("W1", W1), ("N1", N1), ("E1", E1),
      ("TP", TP), ("SK1", SK1), ("SK2", SK2), ("B1", B1), ("Qa", add(O, JB, L + 500)), ("Qj", add(O, JB, L)), ("O", O)]
# Camera heights above sea level at each waypoint (path height = camera - ALT), and speed limits (m/s). Qj is 3 m below C_ALT: C's
# camera stands on the ground under J and looks at the ground at O, which differ by about that much; measured at the joint to 0.4 m.
cam = {"W": GS + ALT, "S": GS + ALT, "S2": GS + ALT, "mid_bay": 420, "approach": 160, "M23": 125, "M12": 125, "W1": 100, "N1": 100, "E1": 105,
       "TP": 220, "SK1": 400, "SK2": 380, "B1": 140, "Qa": 90, "Qj": GO + C_ALT - 3, "O": GO + C_ALT}
for n, _ in HTB: cam[n] = 120
cam.update({"htb_hill": 210, "hotel_n": 195, "hotel_ne": 115, "hotel_e": 55, "hotel_w": 55})
speed = {"W": 40, "S": 60, "S2": 70, "mid_bay": 150, "approach": 60, "M23": 45, "M12": 45, "W1": 45, "N1": 40, "E1": 45, "TP": 80,
         "SK1": 150, "SK2": 150, "B1": 60, "Qa": 30, "Qj": 25, "O": 28}
for n, _ in HTB: speed[n] = 22
speed.update({"htb_hill": 60, "hotel_n": 40, "hotel_ne": 25, "hotel_e": 14, "hotel_w": 12})
names = [n for n, _ in wB]
Bpath = [[p[0], p[1], round(cam[n] - ALT, 1)] for n, p in wB]
Bspeed = [speed[n] for n in names]
# The aim of B at the joints: its point at s = L must be S at ground (h = GS), its last point O at ground (h = GO).
Bpath[1][2] = GS; Bpath[-1][2] = GO
J = add(O, JB, L)
A = [add(S, b, L) for b in [120, 150, 180, 210, 240, 270, 300, 330]] + [W]
# C: from the joint round the sea side of the cranes (anticlockwise, south-east to north), closing in from 600 to 420 m.
c_brgs = [JB, 115, 80, 45, 10]
C = [add(O, b, L + (420 - L) * min(1, i / 3)) for i, b in enumerate(c_brgs)]
print(json.dumps({"B legs (m)": [(n, round(dist(wB[i][1], wB[i + 1][1]))) for i, (n, _) in enumerate(wB[:-1])], "J": J}), file=sys.stderr)

r = {"A": A, "B": Bpath, "Bspeed": Bspeed, "C": C, "names": names}

# ---- the shot script
S = {"lng": S[0], "lat": S[1]}
O = {"lng": O[0], "lat": O[1]}
note = ("Hand-written tour of two shipyards on dorayaki-nagasaki (hfu, 2026-11-29: a slow look at the Sasebo and Oshima shipyards, "
  "waypoints designed and joined; through the Hario radio towers; the Hario Strait as a waypoint). Three planned tracks (E031) joined "
  "without cuts: at each joint the camera's place and the point it looks at are the same on both sides (a planned track starts and "
  "ends at rest). A circles the Sasebo yard at Tategami (look-at 129.7215, 33.1505) at 600 m; B is the transit, looking 600 m ahead "
  "along its path: from the yard down Sasebo Bay, along the front of Hotel Okura JR Huis Ten Bosch (east to west across the canal) and "
  "once round the Huis Ten Bosch tower (the Domtoren; the gaze on the hotel and on the tower's middle: the track's pois, E037, E038), "
  "between the three Hario towers (splat columns at 129.751283 33.065287, 129.753119 "
  "33.067551, 129.749867 33.067737, tops about 194 m above sea level; the line passes about 130 m from each), south to the wide Hario "
  "Strait, east through the narrows over the two Saikai bridges, a right turn over Saikai, west to the bay east of Oshima and in from "
  "the south-east straight at the cranes on the quay; C circles the sea side of the Oshima cranes (look-at 129.6320, 33.0490) at 100 m, "
  "below their tops, closing in from 600 m to 420 m. Path heights of B are camera heights "
  "(above sea level) minus alt_m, chosen from the highest splats within 60 m of the path in the 01JE z17 tiles (at least 35 m clear; "
  "over the bridges about 50 m); speeds_mps limits the speed at each waypoint (fast and high over the bay and Saikai, slow and low at "
  "the towers, the strait and the quay). Not a specification.")
shots = [
  {"type": "track", "subject": "sasebo-shipyard", "intent": "Circle the Sasebo yard slowly, the cranes and the dock against the harbour, ending on the line south.",
   "path": r["A"], "offset_m": 0, "alt_m": ALT, "lead_m": 0, "look_at": S, "max_pitch_deg": 80,
   "motion": {"cruise_mps": 30, "lateral_accel_mps2": 2, "accel_mps2": 1, "heading_dps": 10, "round_m": 150, "time_scale": 1}},
  {"type": "track", "subject": "sasebo-to-oshima", "intent": "Leave over the yard, down Sasebo Bay, between the Hario towers, through the Hario Strait over the Saikai bridges, over Saikai to Oshima.",
   "path": r["B"], "speeds_mps": r["Bspeed"], "offset_m": 0, "alt_m": ALT, "lead_m": L, "pois": [T_HTB + [55], HOTEL + [40]], "pois_near_m": 300, "pois_far_m": 600,
   "motion": {"cruise_mps": 150, "lateral_accel_mps2": 3, "accel_mps2": 2.5, "heading_dps": 10, "round_m": 150, "time_scale": 1}},
  {"type": "track", "subject": "oshima-shipyard", "intent": "Circle the Oshima cranes from the sea, below their tops, closing in: the quay, the ships and the sheds behind.",
   "path": r["C"], "offset_m": 0, "alt_m": C_ALT, "lead_m": 0, "look_at": O, "max_pitch_deg": 84,
   "motion": {"cruise_mps": 30, "lateral_accel_mps2": 2, "accel_mps2": 1, "heading_dps": 10, "round_m": 150, "time_scale": 1}},
  {"type": "crane", "subject": "oshima-shipyard", "intent": "Rise to close: the yard on its island.", "look_at": O, "to": {"alt_m": 1500}, "duration_s": 20, "easing": "easeInOut"},
]
out = {"_demo": "?fixture=nagasaki&shots=shipyards", "_fixture": "nagasaki", "_note": note, "shots": shots}
s = json.dumps(out, ensure_ascii=False)
s = s.replace('"shots": [{', '"shots":[\n{').replace('}, {"type"', '},\n{"type"')
open(sys.argv[1] if len(sys.argv) > 1 else "demo/shots/shipyards.json", "w").write(s + "\n")
