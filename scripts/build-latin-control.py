#!/usr/bin/env python3
"""Build/verify reproducible ASCII Latin fallback control from pinned OFL Noto Sans.
Only U+0020..U+007E (Latin + Common ASCII) are encoded in any unicode cmap.
Unencoded component/ligature glyphs are not a character coverage claim.
"""
from pathlib import Path
from io import BytesIO
from hashlib import sha256
import argparse
import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont

SOURCE_SHA = "89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d"
FONTTOOLS_VERSION = "4.61.1"
REQUIRED = set(range(0x20, 0x7f))
FAMILY = "IndicLab Latin Control"
PS = "IndicLabLatinControl-Regular"

def inspect(data):
    f = TTFont(BytesIO(data), recalcTimestamp=False)
    cmaps = [set(t.cmap) for t in f["cmap"].tables if t.isUnicode()]
    assert cmaps and all(s <= REQUIRED for s in cmaps)
    assert set.union(*cmaps) == REQUIRED
    assert f["name"].getDebugName(1) == FAMILY
    assert f["name"].getDebugName(6) == PS
    assert "Copyright" in f["name"].getDebugName(0)
    return f

def build(source):
    if fontTools.__version__ != FONTTOOLS_VERSION:
        raise RuntimeError("Use exact fontTools " + FONTTOOLS_VERSION)
    if sha256(source).hexdigest() != SOURCE_SHA:
        raise ValueError("Pinned Noto Sans source hash mismatch")
    font = TTFont(BytesIO(source), recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs = [0, 13, 14]
    options.name_languages = ["*"]
    options.name_legacy = False
    tool = subset.Subsetter(options=options)
    tool.populate(unicodes=REQUIRED)
    tool.subset(font)
    name = font["name"]
    # Keep the copyright and license records, and replace primary names.
    # OFL derivative uses an independent name, never an upstream reserved name.
    name.names = [r for r in name.names if r.nameID in {0, 13, 14}]
    for pid,eid,lid in [(3,1,0x409),(1,0,0)]:
        for i,value in {1:FAMILY,2:"Regular",3:"IndicLab Latin Control 1.000",4:FAMILY+" Regular",5:"Version 1.000",6:PS,16:FAMILY,17:"Regular"}.items():
            name.setName(value,i,pid,eid,lid)
    font["head"].fontRevision = 1.0
    if "DSIG" in font:
        del font["DSIG"]
    out = BytesIO()
    font.save(out)
    result=out.getvalue()
    inspect(result)
    return result

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("source",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--verify",action="store_true")
    args=parser.parse_args()
    result=build(args.source.read_bytes())
    if args.verify:
        if args.output.read_bytes()!=result:
            raise ValueError("Subset is not reproducible")
    else:
        with args.output.open("xb") as output: output.write(result)
    print(f"{len(result)} bytes; {len(REQUIRED)} unicode codepoints; sha256={sha256(result).hexdigest()}")

if __name__ == "__main__":
    main()
