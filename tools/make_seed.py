import json
from pathlib import Path
p=Path(__file__).resolve().parents[1]
U='https://www.unicode.org/reports/tr29/'
N='https://www.unicode.org/reports/tr15/'
W='https://www.w3.org/TR/deva-gap/'
rows=[]
def add(id,cat,s,goal,source,kind='observation',expected=None,human=False):
    rows.append(dict(id=id,revision=1,category=cat,scalars=[f'{ord(c):04X}' for c in s],purpose=goal,source=source,oracle=kind,expected=expected,review='candidate',requiresNativeReview=human,license='CC0-1.0-proposed'))
def norm(id,s,expected): add(id,'normalization',s,'Check canonical normalization without losing nukta',N,'standard-candidate',{'form':'NFC','scalars':[f'{ord(c):04X}' for c in expected]})
norm('NOR-001','\u0958','\u0915\u093c');norm('NOR-002','\u0915\u093c','\u0915\u093c');norm('NOR-003','\u095e','\u092b\u093c');norm('NOR-004','\u095c','\u0921\u093c')
for id,s,b in [('GRA-001','क्षि',[0,4]),('GRA-002','नमस्ते',[0,1,2,6]),('GRA-003','क्\u200cष',[0,3,4]),('GRA-004','क्\u200dष',[0,4]),('GRA-005','कि',[0,2]),('GRA-006','A😀क्ष',[0,1,2,5]),('GRA-007','',[0])]: add(id,'grapheme',s,'Default extended grapheme boundaries, not an editing policy',U,'standard-candidate',{'unicode':'18.0.0','scalarBoundaries':b})
for id,s,g in [('SHP-001','कि','Pre-base vowel rendering'),('SHP-002','र्क','Reph placement'),('SHP-003','श्रृ','Conjunct with vowel mark'),('SHP-004','ट्वि','Conjunct and pre-base vowel'),('SHP-005','कँ','Chandrabindu placement')]: add(id,'shaping',s,g,W,human=True)
for id,s,g in [('EDT-001','अक्षर','Arrow and selection trace'),('EDT-002','क्\u200cष','Backspace with ZWNJ'),('EDT-003','क़ि','Delete around combining marks'),('EDT-004','A😀हिंदी','Mixed UTF-16 offsets')]: add(id,'editing',s,g,W,human=True)
for id,s,limit,out in [('TRU-001','क्षिA',1,''),('TRU-002','किम',6,'कि'),('TRU-003','हिंदी',8,'') ,('TRU-004','😀कि',4,'😀')]:
    # explicit UTF-8 budget, whole EGC prefix, no ellipsis; हिंदी starts with 9-byte हिं
    add(id,'truncation',s,'Application-defined maximal whole-EGC prefix within UTF-8 budget; not Unicode conformance',U,'policy-candidate',{'unit':'utf8','budget':limit,'scalars':[f'{ord(c):04X}' for c in out]})
for id,s,g in [('FNT-001','Hindi हिंदी','Mixed Latin/Devanagari fallback'),('FNT-002','क़','Base and mark across font coverage'),('FNT-003','क्षि','Conjunct under fallback'),('FNT-004','₹१२३','Currency and digits')]: add(id,'fallback',s,g,W,human=True)
for id,s,g in [('LAY-001','यह ठीक है ।','Danda wrap with preceding space'),('LAY-002','प्रश्न','Letter spacing across conjunct'),('LAY-003','क्षेत्र','First letter styling'),('LAY-004','यह ठीक है।','Danda wrap without space'),('LAY-005','हिंदी भाषा','Narrow line-height and clipping')]: add(id,'wrapping',s,g,W,human=True)
for id,s,g in [('INP-001','क्ष','IME composition and commit'),('INP-002','कि','Pre-base vowel entry'),('INP-003','क़','Nukta entry'),('INP-004','नमस्ते','Phonetic input commit')]: add(id,'input',s,g,'https://www.w3.org/TR/input-events-2/',human=True)
(p/'corpus/hi-Deva.seed.json').write_text(json.dumps({'schemaVersion':1,'profile':'hi-Deva','status':'candidate','cases':rows},ensure_ascii=False,indent=2)+'\n')
