"""Check actual IndicLab CLI reports on the official version-matched nightly."""
import json
from pathlib import Path
import sys

root = Path(sys.argv[1])
def load(name):
    return json.loads((root / name).read_text(encoding="utf-8"))
def code(stem):
    return int((root / (stem + ".exit")).read_text().strip())
def insist(condition, reason):
    if not condition:
        raise AssertionError(reason)

versions = load("process-versions.json")
insist(versions["unicode"] == "18.0", "Actual runtime Unicode version mismatch")
standards = {}
for version, nrows, grows in (("17.0.0", 20034, 766), ("18.0.0", 20171, 853)):
    stem = "standards-" + version
    r = load(stem + ".json")
    insist(r["runtimeUnicode"] == "18.0" and r["unicodeDataVersion"] == version, "Actual report profile mismatch")
    insist(r["normalization"]["rows"] == nrows and r["normalization"]["checks"] == nrows*20, "Normalization count")
    insist(r["grapheme"]["rows"] == grows and r["grapheme"]["checks"] == grows and r["grapheme"]["available"], "Grapheme count")
    insist(code(stem) == r["exitCode"], "CLI/report exit mismatch")
    standards[version] = {k:r[k] for k in ("status","exitCode","normalization","grapheme")}
    if version == "17.0.0":
        insist(r["status"] == "version-mismatch" and r["exitCode"] == 2, "Mismatched old profile did not fail closed")
candidates = {}
for version in ("17.0.0", "18.0.0"):
    stem = "candidates-" + version
    r = load(stem + ".json")["body"]
    s = r["summary"]
    insist(r["mode"] == "seed-draft" and r["strictProfile"] == version, "Report profile mismatch")
    insist(r["adapter"]["unicodeVersion"] == "18.0.0", "Adapter version mismatch")
    insist(s["requiredCases"] == 26 and s["totalCases"] == 26 and s["optionalCases"] == 0, "Unexpected selected count")
    insist(len(r["results"]) == 26 and all(x["required"] for x in r["results"]), "Candidate case count")
    insist(code(stem) == r["exitCode"], "CLI/report exit mismatch")
    candidates[version] = {"exitCode": r["exitCode"], "summary": s, "nonPass": [{"id":x["id"],"verdict":x["verdict"]} for x in r["results"] if x["verdict"]!="pass"]}
    if version == "17.0.0":
        insist(r["exitCode"] == 2 and s["requiredIncomplete"] == 26 and s["countsByVerdict"]["version-mismatch"] == 26, "Mismatched strict profile did not fail closed")
matching = standards["18.0.0"]
passed = matching["status"] == "pass" and matching["exitCode"] == 0 and matching["normalization"]["mismatches"] == 0 and matching["grapheme"]["mismatches"] == 0 and candidates["18.0.0"]["exitCode"] == 0 and candidates["18.0.0"]["summary"]["requiredPassed"] == 26
report = {"scope":"Published Unicode rows and draft required text candidates on official experimental Node nightly only; not a supported runtime, stable corpus, or linguistic approval.", "versions":versions, "standards":standards, "candidates":candidates, "matchProfilePass":passed}
print(json.dumps(report, ensure_ascii=True, sort_keys=True, indent=2))
sys.exit(0 if passed else 1)
