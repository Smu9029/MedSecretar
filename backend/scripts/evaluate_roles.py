"""Evaluate real local role inference on a fixed set of fictional dialogues."""
import argparse
import asyncio
import json
import os
import time
from pathlib import Path

from app.speakers import analyze_roles


async def evaluate(args):
    cases = json.loads(args.cases.read_text())
    results = []
    for case in cases:
        started = time.monotonic()
        result = await analyze_roles(case["transcript"])
        predicted = {key: value.role for key, value in result.speakers.items()}
        correct = sum(predicted.get(key) == role for key, role in case["expected"].items())
        results.append({**case, "predicted": predicted, "correct": correct,
                        "seconds": round(time.monotonic() - started, 2),
                        "result": result.model_dump()})
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(results, ensure_ascii=False, indent=2))
        print(f"{case['id']}: {correct}/{len(case['expected'])} {predicted}", flush=True)
    total = sum(len(case["expected"]) for case in cases)
    print(f"Correct roles: {sum(case['correct'] for case in results)}/{total}")
    print(f"All roles correct: {sum(case['predicted'] == case['expected'] for case in results)}/{len(cases)}")
    errors = sum(predicted != "unknown" and predicted != case["expected"].get(label)
                 for case in results for label, predicted in case["predicted"].items())
    print(f"Incorrect definite assignments: {errors}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=Path(__file__).resolve().parents[1] / "tests/fixtures/role_dialogues.json")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--model", default="qwen2.5:14b-instruct")
    parser.add_argument("--url", default="http://127.0.0.1:11434")
    args = parser.parse_args()
    os.environ["OLLAMA_ROLE_MODEL"] = args.model
    os.environ["OLLAMA_URL"] = args.url
    asyncio.run(evaluate(args))
