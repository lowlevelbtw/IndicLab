"""Local planning-data checks, not a production runner or conformance claim."""
import json, unicodedata, subprocess, collections, pathlib
from jsonschema import Draft202012Validator
p=pathlib.Path(__file__).resolve().parents[1]
d=json.loads((p/'corpus/hi-Deva.seed.json').read_text()); schema=json.loads((p/'schemas/fixture.schema.json').read_text())
Draft202012Validator.check_schema(schema); Draft202012Validator(schema).validate(d)
def decode(a):
    for x in a:
        n=int(x,16); assert n<=0x10ffff and not 0xd800<=n<=0xdfff and x==f'{n:04X}',x
    return ''.join(chr(int(x,16)) for x in a)
ids=set(); cats=collections.Counter(); norm=0
for c in d['cases']:
    assert c['id'] not in ids; ids.add(c['id']); cats[c['category']]+=1
    s=decode(c['scalars']); e=c['expected']
    if c['category']=='normalization':
        assert unicodedata.normalize(e['form'],s)==decode(e['scalars']),c['id']; norm+=1
    elif c['category']=='grapheme':
        b=e['scalarBoundaries']; assert b==sorted(set(b)) and b[0]==0 and b[-1]==len(s),c['id']
    elif c['category']=='truncation':
        out=decode(e['scalars']); assert s.startswith(out) and len(out.encode())<=e['budget'],c['id']
print('Schema + scalar + unique ID validation:',len(ids),'candidate cases'); print('Categories:',dict(cats)); print('Python Unicode',unicodedata.unidata_version,'NFC comparisons:',norm,'matched (not Unicode 18 conformance)')
js=r'''const fs=require('fs');const d=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); const seg=new Intl.Segmenter('hi',{granularity:'grapheme'}); console.log('Node',process.version,'ICU',process.versions.icu,'Unicode',process.versions.unicode); let g=0,t=0,m=0;for(const c of d.cases){const s=String.fromCodePoint(...c.scalars.map(x=>parseInt(x,16)));const parts=[...seg.segment(s)].map(x=>x.segment);if(c.category==='grapheme'){let b=[0];for(const part of parts)b.push(b.at(-1)+[...part].length);const ok=JSON.stringify(b)===JSON.stringify(c.expected.scalarBoundaries);g++;if(!ok)m++;console.log(c.id,JSON.stringify(b),ok?'match':'DIFFERENCE');}if(c.category==='truncation'){let out='';for(const part of parts){if(Buffer.byteLength(out+part)>c.expected.budget)break;out+=part;}const exp=String.fromCodePoint(...c.expected.scalars.map(x=>parseInt(x,16)));t++;if(out!==exp)m++;console.log(c.id,JSON.stringify(out),out===exp?'match':'DIFFERENCE');}}console.log('Differential observations:',g+t,'differences:',m);if(m)process.exitCode=1;'''
subprocess.run(['node','-e',js,str(p/'corpus/hi-Deva.seed.json')],check=True)
print('Native reviewer approvals: 0; browser / real IME checks: not run; official full UCD suites: not run.')
