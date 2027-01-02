"""D36: invoke the separately installed reference implementations."""
import json
import random
import sys
import time


def sample(group, n):
    from redeal.redeal import Deal, Shape, SmartStack, controls, hcp
    random.seed(1701)
    start = time.perf_counter()
    shape = (Shape("(4333)") + Shape("(4432)") + Shape("(5332)")
             if group == "balanced" else Shape(group))
    values = {"balanced": [15, 16, 17], "7xxx": [20, 21, 22], "(54)xx": [5, 6]}[group]
    stack = SmartStack(shape, controls if group == "(54)xx" else hcp, values)
    prepare = Deal.prepare({"S": stack, **({"N": "A - - -"} if group == "(54)xx" else {})})
    points = [0] * len(values)
    lengths = [0] * (4 if group == "7xxx" else 2 if group == "(54)xx" else 3)
    for _ in range(n):
        hand = prepare()[2]
        points[values.index(hand.controls if group == "(54)xx" else hand.hcp)] += 1
        bucket = (min(hand.shape[1], 3) if group == "7xxx" else
                  hand.shape[0] - 4 if group == "(54)xx" else
                  sum(x >= 4 for x in hand.shape) - 1 if max(hand.shape) == 4 else 2)
        lengths[bucket] += 1
    return dict(points=points, lengths=lengths, total=stack.total,
                ms=round(1000 * (time.perf_counter() - start)))


request = json.load(sys.stdin)
if "boards" in request:
    from endplay.dds import calc_dd_table
    from endplay.types import Deal, Denom, Player
    def solve(pbn):
        table = calc_dd_table(Deal(pbn.replace("-", "")))  # endplay uses empty suits
        return [[table[denom, seat] for seat in Player] for denom in Denom]
    json.dump([solve(pbn) for pbn in request["boards"]], sys.stdout)
else:
    json.dump([sample(g, request["n"]) for g in request["groups"]], sys.stdout)
