#!/usr/bin/env python3
"""Prints situations of a quiz with the value of every option: tools/show_quiz.py DIR [HOW_MANY]"""
import collections, json, sys
q = json.load(open(sys.argv[1] + "/quiz.json")); names = q["options"]
print("best choice:", dict(collections.Counter(names[s["open"][s["best"]]] for s in q["situations"])))
for s in q["situations"][: int(sys.argv[2]) if len(sys.argv) > 2 else 5]:
    order = sorted(range(len(s["open"])), key=lambda i: -s["values"][i])
    print("\n" + s["text"] + "\n   ", "  ".join(f"{names[s['open'][i]]}={s['values'][i]:+.2f}" for i in order), f"| survive {s['survive']:.2f} kill {s['kill']:.2f}")
