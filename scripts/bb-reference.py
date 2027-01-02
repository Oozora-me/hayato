"""D34: invoke the local reference checkout. No source or scenarios are vendored."""
import json
import sys
from bridgebidder.domain.auction import Auction
from bridgebidder.domain.calls import PASS
from bridgebidder.domain.cards import Hand
from bridgebidder.domain.types import Seat, Vulnerability
from bridgebidder.engine.decision import decide_fast
from bridgebidder.engine.selfplay import self_play
from bridgebidder.inference.engine import analyze, prepare_decision
from bridgebidder.system.dsl import load_system

system = load_system()
no_opponent = "--no-opponent" in sys.argv


def play(deal, dealer, vul):
    if not no_opponent:
        return self_play(system, deal, dealer, vul)
    auction = Auction(dealer=dealer, vulnerability=vul)
    while not auction.is_complete:
        seat = auction.next_seat
        if seat in (Seat.E, Seat.W):
            auction.add(PASS)
            continue
        setup = prepare_decision(system, auction, perspective=seat)
        auction.add(decide_fast(setup, deal[seat]))
        if len(auction.calls) > 40:
            raise RuntimeError("runaway")
    return auction


def run(board):
    start, hands = board["deal"].split(":")
    assert start == "N"
    deal = {Seat(s): Hand.parse(h) for s, h in zip("NESW", hands.split(), strict=True)}
    dealer = Seat(board["dealer"])
    vul = Vulnerability.parse(board["vulnerability"])
    auction = play(deal, dealer, vul)
    assert auction.is_complete
    prefix = Auction(dealer=dealer, vulnerability=vul)
    misses = gaps = 0
    for item in analyze(system, auction).annotations:
        if not item.call.is_pass:
            setup = prepare_decision(system, prefix, perspective=item.seat)
            candidate = next((c for c in setup.candidates if c.call == item.call), None)
            context = setup.candidate_ctx(candidate) if candidate else setup.eval_ctx
            interpretation = item.interpretation
            misses += int(interpretation.constraint.fit(deal[item.seat], context) < .5)
            gaps += int(interpretation.is_fallback)
        prefix.add(item.call)
    return dict(id=board["id"], calls=list(map(str, auction.calls)), misbids=misses, undiscussed=gaps)


json.dump([run(board) for board in json.load(sys.stdin)], sys.stdout)
